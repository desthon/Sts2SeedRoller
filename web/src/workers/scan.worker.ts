/**
 * 批量扫描 Worker。
 *
 * 扫描一个种子要跑完整条 RNG 链（遗物洗牌预热 + 三幕消耗 + 先古之民选项），
 * 单线程几万次就会卡住 UI，所以放进 Worker。
 *
 * 种子文本 → 32 位数值用的是 SeedFormatter.ToUIntSeed（确定性哈希），
 * 不是 32 进制解码；32 进制只用于「顺序递增」时生成下一个种子文本。
 */

import { deterministicHash } from '../core/engine/rng';
import { generateNeowOptions } from '../core/engine/neow';
import { buildNeowRewards, type NeowDataset } from '../core/engine/neowRewards';
import { previewRun, type ActPreview } from '../core/engine/preview';
import { loadNeowDataset, loadWorld, type World } from '../core/engine/world';

export interface WorkerRequest {
  /** 站点数据根目录的绝对 URL，由主线程算好传入（Worker 里拿不到 document） */
  baseUrl?: string;
  version: string;
  character: string;
  ascension: number;
  players: number;
  mode: 'random' | 'sequential' | 'stopOnHit';
  count: number;
  startSeed?: string;
  neow?: { relics: string[]; cards: string[]; potions: string[] };
  act2?: { ancient?: string; options: string[] };
  act3?: { ancient?: string; options: string[] };
  events?: string[];
  shopRelics?: string[];
}

export interface WorkerReward {
  optionId: string;
  type: 'card' | 'potion' | 'relic';
  id: string;
  group?: string;
  matched?: boolean;
}

export interface WorkerResult {
  seed: string;
  seedValue: bigint;
  /** 第一幕：涅奥三个选项，以及每个选项实际给出的卡牌/药水 */
  act1Options?: string[];
  act1Rewards?: WorkerReward[];
  act1MatchedOptions?: string[];
  act2Ancient?: string;
  act2Options?: string[];
  act3Ancient?: string;
  act3Options?: string[];
  neowOptions?: string[];
  /** 各幕事件：洗牌顺序 + 可达上界 */
  eventActs?: { actNumber: number; actName: string; reachable: string[] }[];
  /** 第一个商店的三个遗物槽 */
  shopRelicIds?: string[];
  matched: string[];
}

const SEED_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const SEED_LENGTH = 10;
const SEED_MODULUS = 2 ** 50;

export function normalizeSeed(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/I/g, '1');
}

function seedToNumber(seed: string): number {
  let value = 0;
  for (const ch of normalizeSeed(seed)) {
    const index = SEED_ALPHABET.indexOf(ch);
    value = value * SEED_ALPHABET.length + (index < 0 ? 0 : index);
  }
  return value;
}

function numberToSeed(value: number): string {
  let rest = ((value % SEED_MODULUS) + SEED_MODULUS) % SEED_MODULUS;
  const chars: string[] = new Array<string>(SEED_LENGTH).fill('0');
  for (let i = SEED_LENGTH - 1; i >= 0; i -= 1) {
    chars[i] = SEED_ALPHABET[rest % SEED_ALPHABET.length] as string;
    rest = Math.floor(rest / SEED_ALPHABET.length);
  }
  return chars.join('');
}

export function advanceSeed(seed: string, delta: number): string {
  return numberToSeed(seedToNumber(seed) + delta);
}

export function seedToUInt(seed: string): bigint {
  return deterministicHash(normalizeSeed(seed));
}

function randomSeedText(): string {
  let out = '';
  for (let i = 0; i < SEED_LENGTH; i += 1) {
    out += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
  }
  return out;
}

function needNeow(req: WorkerRequest): boolean {
  return (req.neow?.relics.length ?? 0) > 0 || (req.neow?.cards.length ?? 0) > 0 || (req.neow?.potions.length ?? 0) > 0;
}

function needAncients(req: WorkerRequest): boolean {
  return (
    Boolean(req.act2?.ancient) ||
    (req.act2?.options.length ?? 0) > 0 ||
    Boolean(req.act3?.ancient) ||
    (req.act3?.options.length ?? 0) > 0 ||
    (req.events?.length ?? 0) > 0 ||
    (req.shopRelics?.length ?? 0) > 0
  );
}

function checkAct(
  act: ActPreview | undefined,
  condition: { ancient?: string; options: string[] } | undefined,
  matched: string[],
  labels: { ancient: string; option: string },
): boolean {
  if (!condition) return true;
  const wantsAncient = Boolean(condition.ancient);
  const wantsOptions = condition.options.length > 0;
  if (!wantsAncient && !wantsOptions) return true;
  if (!act) return false;

  if (wantsAncient && act.ancientId !== condition.ancient?.toUpperCase()) return false;
  for (const optionId of condition.options) {
    if (!act.optionIds.includes(optionId)) return false;
  }

  if (wantsAncient) matched.push(`${labels.ancient}·${act.ancientId}`);
  for (const optionId of condition.options) matched.push(`${labels.option}·${optionId}`);
  return true;
}

export function evaluate(
  world: World,
  neowData: NeowDataset | undefined,
  req: WorkerRequest,
  seedText: string,
): WorkerResult | undefined {
  const seedValue = seedToUInt(seedText);
  const matched: string[] = [];
  let neowOptions: string[] | undefined;

  if (needNeow(req)) {
    const neow = generateNeowOptions(seedValue, req.version, req.players, true);
    neowOptions = neow.optionIds;
    for (const relicId of req.neow?.relics ?? []) {
      if (!neow.optionIds.includes(relicId)) return undefined;
      matched.push(`涅奥·${neowData?.cardNames?.[relicId] ?? relicId}`);
    }

    const wantCards = req.neow?.cards ?? [];
    const wantPotions = req.neow?.potions ?? [];
    if (wantCards.length > 0 || wantPotions.length > 0) {
      if (!neowData) return undefined;
      // 三个选项各用独立 RNG 流，可以分别算明细后合并
      const rewards = neow.optionIds.flatMap((optionId) =>
        buildNeowRewards(optionId, neowData, {
          runSeed: seedValue,
          character: req.character,
          playerCount: req.players,
          ascensionLevel: req.ascension,
        }),
      );

      for (const cardId of wantCards) {
        if (!rewards.some((reward) => reward.type === 'card' && reward.id === cardId)) return undefined;
        matched.push(`涅奥卡牌·${neowData.cardNames?.[cardId] ?? cardId}`);
      }
      for (const potionId of wantPotions) {
        if (!rewards.some((reward) => reward.type === 'potion' && reward.id === potionId)) return undefined;
        matched.push(`涅奥药水·${neowData.potionNames?.[potionId] ?? potionId}`);
      }
    }
  }

  let acts: ActPreview[] = [];
  let eventActs: WorkerResult['eventActs'];
  let shopRelicIds: string[] | undefined;
  let previewed = false;

  // 完整预览按需计算：筛选条件要它就跑一次，命中后详情面板也要它。
  // 只设涅奥条件时曾经跳过这里，导致命中结果里第二、三幕先古之民是空的。
  const ensurePreview = () => {
    if (previewed) return;
    previewed = true;
    const preview = previewRun(world, seedValue, req.character, req.players);
    acts = preview.acts;
    eventActs = preview.eventActs.map((a) => ({
      actNumber: a.actNumber,
      actName: a.actName,
      reachable: a.reachable,
    }));
    shopRelicIds = preview.shopRelicIds;
  };

  if (needAncients(req)) {
    ensurePreview();

    const act2 = acts.find((act) => act.actNumber === 2);
    const act3 = acts.find((act) => act.actNumber === 3);
    if (!checkAct(act2, req.act2, matched, { ancient: '第二幕先古之民', option: '第二幕选项' })) return undefined;
    if (!checkAct(act3, req.act3, matched, { ancient: '第三幕先古之民', option: '第三幕选项' })) return undefined;

    for (const eventId of req.events ?? []) {
      if (!(eventActs ?? []).some((a) => a.reachable.includes(eventId))) return undefined;
      matched.push(`事件·${eventId}`);
    }
    for (const relicId of req.shopRelics ?? []) {
      if (!(shopRelicIds ?? []).includes(relicId)) return undefined;
      matched.push(`商店·${relicId}`);
    }
  }

  // 命中后把三幕全算出来，详情面板要用；未命中的种子不会走到这里
  ensurePreview();

  // 没设涅奥条件也要把第一幕算出来，详情面板要用；
  // 只在命中后补算，热路径上不增加开销
  if (!neowOptions) {
    neowOptions = generateNeowOptions(seedValue, req.version, req.players, true).optionIds;
  }
  const matchedCardIds = new Set(req.neow?.cards ?? []);
  const matchedPotionIds = new Set(req.neow?.potions ?? []);
  const act1Rewards: WorkerReward[] = neowData
    ? neowOptions.flatMap((optionId) =>
        buildNeowRewards(optionId, neowData, {
          runSeed: seedValue,
          character: req.character,
          playerCount: req.players,
          ascensionLevel: req.ascension,
        }).map((reward) => ({
          optionId,
          type: reward.type,
          id: reward.id,
          group: reward.group,
          matched:
            reward.type === 'card'
              ? matchedCardIds.has(reward.id)
              : reward.type === 'potion'
                ? matchedPotionIds.has(reward.id)
                : false,
        })),
      )
    : [];
  // 遗物条件命中的是选项本身，卡牌/药水命中则连带把所在选项点亮
  const act1MatchedOptions = [
    ...new Set([
      ...(req.neow?.relics ?? []).filter((id) => neowOptions?.includes(id)),
      ...act1Rewards.filter((reward) => reward.matched).map((reward) => reward.optionId),
    ]),
  ];

  return {
    seed: seedText,
    seedValue,
    act1Options: neowOptions,
    act1Rewards,
    act1MatchedOptions,
    act2Ancient: acts.find((a) => a.actNumber === 2)?.ancientId,
    act2Options: acts.find((a) => a.actNumber === 2)?.optionIds,
    act3Ancient: acts.find((a) => a.actNumber === 3)?.ancientId,
    act3Options: acts.find((a) => a.actNumber === 3)?.optionIds,
    eventActs,
    shopRelicIds,
    neowOptions,
    matched,
  };
}

export interface ScanMessage {
  type: 'progress' | 'hit' | 'done' | 'error';
  scanned?: number;
  hit?: WorkerResult;
  message?: string;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const world = await loadWorld(req.version, req.baseUrl);
    // 第一幕明细要用到卡池/药水池，命中详情里一直需要，直接常驻加载（有缓存）
    const neowData = await loadNeowDataset(req.version, req.baseUrl);
    const results: WorkerResult[] = [];
    const start = req.startSeed && req.startSeed.trim().length > 0 ? normalizeSeed(req.startSeed) : randomSeedText();
    const total = Math.max(1, req.count);
    const BATCH = 200;

    for (let i = 0; i < total; i += 1) {
      const seedText = req.mode === 'random' ? randomSeedText() : advanceSeed(start, i);
      const hit = evaluate(world, neowData, req, seedText);
      if (hit) {
        results.push(hit);
        (self as unknown as Worker).postMessage({ type: 'hit', hit } satisfies ScanMessage);
        if (req.mode === 'stopOnHit') break;
      }

      if (i % BATCH === 0 || i === total - 1) {
        (self as unknown as Worker).postMessage({ type: 'progress', scanned: i + 1 } satisfies ScanMessage);
        // 让出主线程消息队列，保证 abort 能及时生效
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    (self as unknown as Worker).postMessage({ type: 'done', scanned: total, hit: undefined } satisfies ScanMessage);
  } catch (error) {
    (self as unknown as Worker).postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    } satisfies ScanMessage);
  }
};
