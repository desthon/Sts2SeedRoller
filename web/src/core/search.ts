/**
 * 搜索接口层 —— 类型定义 + 对算法层的唯一入口。
 *
 * 当前实现：search() 直接转调 src/core/searchEngine.ts（Worker 批量扫描）。
 * fakeSearch() 保留为不依赖引擎的演示实现，供 UI 单独调试使用。
 *
 * 对接约定（算法层必读）：
 *   1. search() 必须是异步的，且在扫描过程中周期调用 onProgress(已扫描数)，
 *      让 UI 的状态条能实时更新；调用频率建议 <= 20 次/秒。
 *   2. signal.aborted 为 true 时应尽快返回：可以 resolve 已找到的结果，
 *      也可以 throw 一个 name === 'AbortError' 的错误，UI 两种都处理。
 *   3. matched 里放"人话"标签（中文），UI 直接渲染成结果行的标签，不再二次翻译。
 *   4. SeedResult.act1 带第一幕涅奥的三个选项和每项实际给出的卡牌/药水，
 *      由 Worker 在命中后补算（热路径上不算，避免拖慢扫描）。
 */

import { loadVersionData, type AncientInfo, type VersionData } from '../data/loader';
import { getAncientName } from '../data/ancients';
import { searchSeeds } from './searchEngine';

export interface SearchRequest {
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
  /** 要求这些事件在该幕的可达范围内（洗牌后前 ? 节点数个） */
  events?: string[];
  /** 要求第一个商店的三个遗物槽里出现这些遗物 */
  shopRelics?: string[];
}

/** 涅奥某个选项实际给出的东西 */
export interface Act1Reward {
  optionId: string;
  type: 'card' | 'potion' | 'relic';
  id: string;
  /** 该项内部的分组，例如「卡包 1」「选项 2」 */
  group?: string;
  /** 这条是否命中了用户设的筛选条件 */
  matched?: boolean;
}

/** 第一幕：涅奥三选一，以及每一项的卡牌/药水明细 */
export interface Act1Result {
  options: string[];
  rewards: Act1Reward[];
  /** 因遗物条件直接命中的选项 id */
  matchedOptions?: string[];
}

export interface SeedResult {
  seed: string;
  act1?: Act1Result;
  act2Ancient?: string;
  act2Options?: string[];
  act3Ancient?: string;
  act3Options?: string[];
  /** 各幕事件：可达上界（洗牌后前 ? 节点数个） */
  eventActs?: { actNumber: number; actName: string; reachable: string[] }[];
  /** 第一个商店的三个遗物槽 */
  shopRelicIds?: string[];
  matched: string[];
}

/* ------------------------------------------------------------------ */
/* 种子字符串工具（与 src-ref/src/SeedModel/Seeds/SeedFormatter.cs 一致） */
/* ------------------------------------------------------------------ */

/** 游戏种子字母表：0-9 + A-Z，剔除容易混淆的 I 与 O */
export const SEED_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const SEED_LENGTH = 10;
/** 1UL << 50，种子数值上限 */
const SEED_MODULUS = 2 ** 50;

export function normalizeSeed(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/I/g, '1');
}

export function isValidSeed(raw: string): boolean {
  const seed = normalizeSeed(raw);
  if (seed.length !== SEED_LENGTH) return false;
  for (const ch of seed) {
    if (!SEED_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export function randomSeed(): string {
  let out = '';
  for (let i = 0; i < SEED_LENGTH; i += 1) {
    out += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
  }
  return out;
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
  const chars: string[] = new Array(SEED_LENGTH).fill('0');
  for (let i = SEED_LENGTH - 1; i >= 0; i -= 1) {
    chars[i] = SEED_ALPHABET[rest % SEED_ALPHABET.length] as string;
    rest = Math.floor(rest / SEED_ALPHABET.length);
  }
  return chars.join('');
}

/** 顺序递增：种子按 32 进制加 delta，超过 2^50 回绕 */
export function advanceSeed(seed: string, delta: number): string {
  return numberToSeed(seedToNumber(seed) + delta);
}

/* ------------------------------------------------------------------ */
/* 条件 → 标签                                                          */
/* ------------------------------------------------------------------ */

function pickRandom<T>(items: T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(Math.random() * items.length)];
}

function pickSome<T>(items: T[], count: number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (picked.length < count && pool.length > 0) {
    const index = Math.floor(Math.random() * pool.length);
    const [item] = pool.splice(index, 1);
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

function optionLabel(data: VersionData, optionId: string): string {
  return data.optionById[optionId]?.title ?? optionId;
}

function buildMatchedLabels(req: SearchRequest, data: VersionData): string[] {
  const labels: string[] = [];

  for (const relicId of req.neow?.relics ?? []) {
    const relic = data.neow.find((o) => o.relicId === relicId || o.id === relicId);
    labels.push(`涅奥遗物·${relic?.title ?? relicId}`);
  }
  for (const cardId of req.neow?.cards ?? []) {
    const card = data.cards.find((c) => c.id === cardId);
    labels.push(`涅奥卡牌·${card?.title ?? cardId}`);
  }
  for (const potionId of req.neow?.potions ?? []) {
    const potion = data.potions.find((p) => p.id === potionId);
    labels.push(`涅奥药水·${potion?.title ?? potionId}`);
  }

  if (req.act2?.ancient) {
    labels.push(`第二幕先古之民·${getAncientName(req.act2.ancient)}`);
  }
  for (const optionId of req.act2?.options ?? []) {
    labels.push(`第二幕选项·${optionLabel(data, optionId)}`);
  }
  if (req.act3?.ancient) {
    labels.push(`第三幕先古之民·${getAncientName(req.act3.ancient)}`);
  }
  for (const optionId of req.act3?.options ?? []) {
    labels.push(`第三幕选项·${optionLabel(data, optionId)}`);
  }

  return labels;
}

/* ------------------------------------------------------------------ */
/* 假实现（算法层替换这一段）                                            */
/* ------------------------------------------------------------------ */

const FAKE_SCAN_DURATION_MS = 300;
const FAKE_PROGRESS_TICKS = 12;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function abortedError(): Error {
  const error = new Error('搜索已停止');
  error.name = 'AbortError';
  return error;
}

function resolveAct(
  pool: AncientInfo[],
  requestedAncient: string | undefined,
  requestedOptions: string[],
): { ancient: string; options: string[] } | undefined {
  const ancient =
    (requestedAncient
      ? pool.find((a) => a.id === requestedAncient.toUpperCase())
      : undefined) ?? pickRandom(pool);
  if (!ancient) return undefined;

  const requested = requestedOptions.filter((id) => ancient.options.some((o) => o.id === id));
  const extras = pickSome(
    ancient.options.filter((o) => !requested.includes(o.id)),
    requested.length > 0 ? 1 : 2,
  ).map((o) => o.id);

  return { ancient: ancient.id, options: [...requested, ...extras] };
}

/**
 * 演示用假实现：延时 300ms 模拟扫描，返回 3-5 条（stopOnHit 模式 1 条）随机结果。
 * 不参与生产路径，仅在没有算法引擎时用来调试 UI。
 */
export async function fakeSearch(
  req: SearchRequest,
  onProgress: (scanned: number) => void,
  signal: AbortSignal,
): Promise<SeedResult[]> {
  const data = await loadVersionData(req.version);

  const total = Math.max(1, Math.floor(req.count));
  const tickMs = FAKE_SCAN_DURATION_MS / FAKE_PROGRESS_TICKS;

  for (let tick = 1; tick <= FAKE_PROGRESS_TICKS; tick += 1) {
    await sleep(tickMs);
    if (signal.aborted) throw abortedError();
    onProgress(Math.round((total * tick) / FAKE_PROGRESS_TICKS));
  }

  const hitCount = req.mode === 'stopOnHit' ? 1 : 3 + Math.floor(Math.random() * 3);
  const baseSeed = req.startSeed && isValidSeed(req.startSeed) ? normalizeSeed(req.startSeed) : randomSeed();
  const matched = buildMatchedLabels(req, data);

  const results: SeedResult[] = [];
  const used = new Set<string>();

  for (let i = 0; i < hitCount; i += 1) {
    let seed = req.mode === 'random' ? randomSeed() : advanceSeed(baseSeed, i * 137 + i);
    while (used.has(seed)) {
      seed = advanceSeed(seed, 1);
    }
    used.add(seed);

    const act2 = resolveAct(data.act2Ancients, req.act2?.ancient, req.act2?.options ?? []);
    const act3 = resolveAct(data.act3Ancients, req.act3?.ancient, req.act3?.options ?? []);

    results.push({
      seed,
      act2Ancient: act2?.ancient,
      act2Options: act2?.options,
      act3Ancient: act3?.ancient,
      act3Options: act3?.options,
      matched,
    });
  }

  if (signal.aborted) throw abortedError();
  onProgress(total);
  return results;
}

/**
 * 对外唯一入口。UI 只依赖这个签名，内部实现可以随时替换。
 * 停止语义：signal 触发后 searchSeeds 会 terminate Worker 并 resolve 已找到的结果，
 * 不抛 AbortError —— UI 侧因此把"用户点了停止"和"正常完成"分开用 status 表达。
 */
export async function search(
  req: SearchRequest,
  onProgress: (scanned: number) => void,
  signal: AbortSignal,
): Promise<SeedResult[]> {
  return searchSeeds(req, onProgress, signal);
}
