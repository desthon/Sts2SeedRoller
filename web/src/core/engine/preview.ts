/**
 * 单种子预览：遗物洗牌预热 → 逐幕消耗 RNG → 先古之民 → 先古之民选项。
 *
 * 逐行对应 C# 侧：
 *   Sts2RelicShufflePrimer.Prime
 *   Sts2RunSimulator.Analyze / ConsumeAct
 *   Sts2RunPreviewer 的先古之民段落（eventRng = seed + PlayerNetId, salt = 先古之民 id）
 *   AncientEventLogic 各先古之民的选项池
 *
 * 已与参考实现（SeedCli --include-all-acts）对拍：种子 12345、1000-1011 共 13 个，
 * 第二/三幕先古之民与选项完全一致。
 */

import { GameRng, GrabBag } from './rng';
import type { ActBlueprint, World } from './world';

/** 玩家的网络 id，游戏里房主固定为 1；它参与先古之民选项 RNG 的种子计算 */
export const DEFAULT_PLAYER_NET_ID = 1;

const TRACKED_RARITIES = new Set(['Common', 'Uncommon', 'Rare', 'Shop']);
const ELITE_SHELF_SIZE = 15;

export interface ActPreview {
  actNumber: number;
  actName: string;
  ancientId: string;
  optionIds: string[];
}

/** 一幕里事件的实际可达范围。事件按洗牌顺序消耗，只有前 ? 节点数个会出现。 */
export interface EventActPreview {
  actNumber: number;
  actName: string;
  /** 洗牌后的事件顺序（该幕事件 + 共享事件） */
  eventSequence: string[];
  /** 该幕 ? 节点数，作为能遇到的事件数上界 */
  eventLimit: number;
  /** 保守上界：洗牌后的前 eventLimit 个 */
  reachable: string[];
}

export interface RunPreview {
  seedValue: bigint;
  character: string;
  acts: ActPreview[];
  eventActs: EventActPreview[];
  /** 第一个商店的三个遗物槽（只算遗物，不算药水与卡牌） */
  shopRelicIds: string[];
}

function shuffleBag(
  rng: GameRng,
  sequence: readonly string[],
  trackedOnly: boolean,
  rarities: Record<string, string>,
): Map<string, string[]> {
  const buckets = new Map<string, string[]>();
  for (const relicId of sequence) {
    const rarity = rarities[relicId] ?? 'None';
    if (trackedOnly && !TRACKED_RARITIES.has(rarity)) continue;
    const bucket = buckets.get(rarity);
    if (bucket) bucket.push(relicId);
    else buckets.set(rarity, [relicId]);
  }
  // 游戏里是 foreach (_deques.Values) value2.UnstableShuffle(rng)：
  // 每个桶都洗，哪怕只有一个元素——UnstableShuffle 内部先 NextUnsignedLong() 重播子 RNG，
  // 单元素也会消耗一次。这里不能跳过。
  for (const list of buckets.values()) {
    rng.shuffle(list);
  }
  return buckets;
}

/** 预热：先洗共享袋（全部稀有度），再为每个玩家洗一次个人袋（仅 Common/Uncommon/Rare/Shop） */
function primeRelicShuffle(
  rng: GameRng,
  world: World,
  character: string,
  playerCount: number,
): Map<string, string[]> {
  const shared = [...world.relicPools.sharedSequence];
  const characterRelics = world.relicPools.characters[character] ?? [];
  const combined = [...shared, ...characterRelics];
  const { rarities } = world.relicPools;

  shuffleBag(rng, shared, false, rarities);
  let playerBuckets = new Map<string, string[]>();
  for (let i = 0; i < Math.max(1, playerCount); i += 1) {
    playerBuckets = shuffleBag(rng, combined, true, rarities);
  }
  return playerBuckets;
}

/**
 * 第一幕二选一：Underdocks / Overgrowth。
 *
 * 对应 StartRunLobby.BeginRunLocally：
 *   Rng rng = new Rng(GetDeterministicHashCode(seed), "act_selection");
 *   ActModel.GetRandomList(rng, ...)  // 每个幕序号一次 NextItem
 *
 * 顺序由 ModelDb.Acts 保证：按幕序号、再按 default/非 default 排，
 * 所以第一幕组是 [Overgrowth, Underdocks]。独立流，不消耗 up_front。
 */
function resolveActOne(world: World, runSeed: bigint): ActBlueprint {
  const choices = world.acts.filter((act) => act.number === 1);
  const ordered = ['Overgrowth', 'Underdocks']
    .map((name) => choices.find((act) => act.name === name))
    .filter((act): act is ActBlueprint => act !== undefined);
  if (ordered.length > 0) {
    const rng = new GameRng(runSeed, 'act_selection');
    return rng.nextItem(ordered) as ActBlueprint;
  }
  return choices[0] as ActBlueprint;
}

function resolveActs(world: World, runSeed: bigint): ActBlueprint[] {
  const later = world.acts.filter((act) => act.number > 1);
  const actOne = resolveActOne(world, runSeed);
  return [actOne, ...later];
}

function sharesTags(a: { tags: string[] }, b: { tags: string[] }): boolean {
  if (a.tags.length === 0 || b.tags.length === 0) return false;
  return a.tags.some((tag) => b.tags.includes(tag));
}

function addWithoutRepeatingTags<T extends { tags: string[] }>(
  target: T[],
  bag: GrabBag<T>,
  rng: GameRng,
): void {
  const last = target.length > 0 ? (target[target.length - 1] as T) : undefined;
  let drawn: T | undefined;
  if (last) {
    drawn = bag.grabAndRemove(rng, (candidate) => !sharesTags(candidate, last) && candidate !== last);
  }
  if (!drawn) {
    drawn = bag.grabAndRemove(rng);
  }
  if (drawn) target.push(drawn);
}

/** 共享先古之民分配：先把池洗一遍，再逐幕抽 0..pool.Count 个 */
function assignSharedAncients(rng: GameRng, acts: ActBlueprint[], sharedAncients: readonly string[]): Map<number, string[]> {
  const assignments = new Map<number, string[]>();
  const pool = [...sharedAncients];
  if (pool.length === 0) return assignments;

  rng.shuffle(pool);
  for (let i = 1; i < acts.length; i += 1) {
    const pullCount = rng.nextInt(pool.length + 1);
    if (pullCount <= 0) continue;
    assignments.set(i, pool.splice(0, pullCount));
  }
  return assignments;
}

/**
 * 该幕的 ? 节点数，对应 ActModel.GetMapPointTypes：
 *   restCount    = mapRng.NextGaussianInt(7, 1, 6, 7)     ← 先算，要消耗掉
 *   unknownCount = mapRng.NextGaussianInt(12, 1, 10, 14)
 * 蜂巢与荣耀在各自 Act 子类里再减 1。
 * 地图 RNG 是 new Rng(seed, $"act_{index + 1}_map")。
 */
function mapUnknownCount(runSeed: bigint, actNumber: number, actName: string): number {
  const mapRng = new GameRng(runSeed, `act_${actNumber}_map`);
  mapRng.nextGaussianInt(7, 1, 6, 7);
  const unknown = mapRng.nextGaussianInt(12, 1, 10, 14);
  const reduced = actName === 'Hive' || actName === 'Glory';
  return Math.max(0, unknown - (reduced ? 1 : 0));
}

/** 一幕的完整 RNG 消耗顺序：事件 → 普通遭遇 → 精英 → Boss → 先古之民 */
function consumeAct(
  act: ActBlueprint,
  rng: GameRng,
  world: World,
  sharedForAct: readonly string[],
  playerCount: number,
): { ancientId: string; events: string[] } {
  const roomCount = playerCount > 1 ? Math.max(0, act.baseRooms - 1) : act.baseRooms;

  // 1. 事件洗牌
  const events: string[] = [...act.events, ...world.sharedEvents];
  rng.shuffle(events);

  // 2. 普通遭遇：先 weakRooms 个弱怪，其余普通怪
  const normal: EncounterLike[] = [];
  const weakRooms = Math.min(act.weakRooms, roomCount);
  let weakBag = new GrabBag(act.weak);
  for (let i = 0; i < weakRooms; i += 1) {
    if (!weakBag.any()) weakBag = new GrabBag(act.weak);
    addWithoutRepeatingTags(normal, weakBag, rng);
  }
  let regularBag = new GrabBag(act.regular);
  for (let i = weakRooms; i < roomCount; i += 1) {
    if (!regularBag.any()) regularBag = new GrabBag(act.regular);
    addWithoutRepeatingTags(normal, regularBag, rng);
  }

  // 3. 精英货架：固定抓 15 次
  if (act.elite.length > 0) {
    const eliteList: EncounterLike[] = [];
    let eliteBag = new GrabBag(act.elite);
    for (let i = 0; i < ELITE_SHELF_SIZE; i += 1) {
      if (!eliteBag.any()) eliteBag = new GrabBag(act.elite);
      addWithoutRepeatingTags(eliteList, eliteBag, rng);
    }
  }

  // 4. Boss
  rng.nextItem(act.boss);

  // 5. 先古之民
  const available = [...act.ancientIds, ...sharedForAct];
  const ancientId = rng.nextItem(available) ?? available[0] ?? '';
  return { ancientId, events };
}

type EncounterLike = { id: string; tags: string[] };

/* ------------------------------------------------------------------ */
/* 先古之民选项池（硬编码，与 AncientEventLogic 各子类一一对应）            */
/* ------------------------------------------------------------------ */

/** 五个可选角色，用于 OROBAS 的「另一个角色」抽取 */
const ALL_CHARACTERS = ['Ironclad', 'Silent', 'Defect', 'Necrobinder', 'Regent', 'Fool'];

const OROBAS_POOL1 = ['ELECTRIC_SHRYMP', 'GLASS_EYE', 'SAND_CASTLE'];
// Orobas.OptionPool2 是 4 个：AlchemicalCoffer / Driftwood / RadiantPearl / SandCastle
const OROBAS_POOL2 = ['ALCHEMICAL_COFFER', 'DRIFTWOOD', 'RADIANT_PEARL', 'SAND_CASTLE'];
const OROBAS_POOL3 = ['TOUCH_OF_OROBAS', 'ARCHAIC_TOOTH'];

const PAEL_POOL1 = ['PAELS_FLESH', 'PAELS_HORN', 'PAELS_TEARS'];
/** 注意顺序：WING/CLAW/TOOTH 各出现两次，增生组织在最后一位（index 6） */
const PAEL_POOL2 = ['PAELS_WING', 'PAELS_CLAW', 'PAELS_TOOTH', 'PAELS_WING', 'PAELS_CLAW', 'PAELS_TOOTH', 'PAELS_GROWTH'];
const PAEL_POOL3 = ['PAELS_EYE', 'PAELS_BLOOD', 'PAELS_LEGION'];

const TEZCATARA_POOL1 = ['VERY_HOT_COCOA', 'YUMMY_COOKIE', 'NUTRITIOUS_SOUP'];
const TEZCATARA_POOL2 = ['BIIIG_HUG', 'STORYBOOK', 'TOASTY_MITTENS'];
const TEZCATARA_POOL3 = ['GOLDEN_COMPASS', 'PUMPKIN_CANDLE', 'TOY_BOX', 'SEAL_OF_GOLD'];

const VAKUU_POOL1 = ['BLOOD_SOAKED_ROSE', 'WHISPERING_EARRING', 'FIDDLE'];
const VAKUU_POOL2 = ['PRESERVED_FOG', 'SERE_TALON', 'DISTINGUISHED_CAPE'];
const VAKUU_POOL3 = ['CHOICES_PARADOX', 'MUSIC_BOX', 'LORDS_PARASOL', 'JEWELED_MASK'];

const NONUPEIPE_BASE = [
  'BLESSED_ANTLER',
  'BRILLIANT_SCARF',
  'DELICATE_FROND',
  'DIAMOND_DIADEM',
  'FUR_COAT',
  'GLITTER',
  'JEWELRY_BOX',
  'LOOMING_FRUIT',
  'SIGNET_RING',
];

const TANX_BASE = [
  'CLAWS',
  'CROSSBOW',
  'IRON_CLUB',
  'MEAT_CLEAVER',
  'SAI',
  'SPIKED_GAUNTLETS',
  'TANXS_WHISTLE',
  'THROWING_AXE',
  'WAR_HAMMER',
];

function pickThreeFromPools(rng: GameRng, p1: readonly string[], p2: readonly string[], p3: readonly string[]): string[] {
  return [p1[rng.nextInt(p1.length)] as string, p2[rng.nextInt(p2.length)] as string, p3[rng.nextInt(p3.length)] as string];
}

/**
 * DARV 的遗物套装：每组按幕过滤，各抽 1 个进池，洗牌后取前两个 + 尘埃古书。
 * ActIndex 1 = 第二幕，2 = 第三幕（与 C# 侧 AncientGenerationContext.ActIndex 一致）。
 */
const DARV_SETS: { minAct: number; maxAct: number; relic: string }[] = [
  // Darv 静态构造里是 11 个独立 ValidRelicSet，每个只装一个遗物。
  // minAct/maxAct 以 actIndex 计（1 = 第二幕，2 = 第三幕），对应 C# 的 CurrentActIndex 判断。
  { minAct: 0, maxAct: 99, relic: 'ASTROLABE' },
  { minAct: 0, maxAct: 99, relic: 'BLACK_STAR' },
  { minAct: 0, maxAct: 99, relic: 'CALLING_BELL' },
  { minAct: 0, maxAct: 99, relic: 'EMPTY_CAGE' },
  { minAct: 0, maxAct: 99, relic: 'PANDORAS_BOX' },
  { minAct: 0, maxAct: 99, relic: 'RUNIC_PYRAMID' },
  { minAct: 0, maxAct: 99, relic: 'SNECKO_EYE' },
  { minAct: 1, maxAct: 1, relic: 'ECTOPLASM' },
  { minAct: 1, maxAct: 1, relic: 'SOZU' },
  { minAct: 1, maxAct: 99, relic: 'PHILOSOPHERS_STONE' },
  { minAct: 1, maxAct: 99, relic: 'VELVET_CHOKER' },
];

/** 生成某位先古之民的三个选项。未知先古之民返回空数组。 */
export function generateAncientOptions(ancientId: string, rng: GameRng, actIndex = 1, character = 'Ironclad'): string[] {
  switch (ancientId.toUpperCase()) {
    case 'DARV': {
      const pool: string[] = [];
      for (const set of DARV_SETS) {
        if (actIndex < set.minAct || actIndex > set.maxAct) continue;
        // 每组只有一个遗物，但 NextInt(1) 照样消耗一次采样，不能跳过
        rng.nextInt(1);
        pool.push(set.relic);
      }
      rng.shuffle(pool);
      if (rng.nextBool()) {
        return [pool[0] as string, pool[1] as string, 'DUSTY_TOME'];
      }
      return [pool[0] as string, pool[1] as string, pool[2] as string];
    }
    case 'OROBAS': {
      // 池 1 会插入 PRISMATIC_GEM / SEA_GLASS 之一：先为「另一个角色」消耗一次 NextItem，
      // 再按 1/3 概率二选一。那个角色只用于选项备注，但 RNG 消耗必须复现。
      const others = ALL_CHARACTERS.filter((c) => c !== character);
      if (others.length > 0) rng.nextItem(others);
      const special = rng.nextFloat() < 1 / 3 ? 'PRISMATIC_GEM' : 'SEA_GLASS';
      const pool1 = [...OROBAS_POOL1, special];
      return [
        pool1[rng.nextInt(pool1.length)] as string,
        OROBAS_POOL2[rng.nextInt(OROBAS_POOL2.length)] as string,
        OROBAS_POOL3[rng.nextInt(OROBAS_POOL3.length)] as string,
      ];
    }
    case 'PAEL':
      return pickThreeFromPools(rng, PAEL_POOL1, PAEL_POOL2, PAEL_POOL3);
    case 'TEZCATARA':
      return pickThreeFromPools(rng, TEZCATARA_POOL1, TEZCATARA_POOL2, TEZCATARA_POOL3);
    case 'VAKUU':
      // AncientEventModel.GetOptionsFromThreePools：三个池各 NextItem 一次，不洗牌
      return pickThreeFromPools(rng, VAKUU_POOL1, VAKUU_POOL2, VAKUU_POOL3);
    case 'NONUPEIPE': {
      const pool = [...NONUPEIPE_BASE, 'BEAUTIFUL_BRACELET'];
      rng.shuffle(pool);
      return [pool[0] as string, pool[1] as string, pool[2] as string];
    }
    case 'TANX': {
      const pool = [...TANX_BASE, 'TRI_BOOMERANG'];
      rng.shuffle(pool);
      return [pool[0] as string, pool[1] as string, pool[2] as string];
    }
    default:
      return [];
  }
}

/**
 * 完整预览一个种子：返回第二、三幕的先古之民与选项。
 * seedValue 是种子的 32 位数值（由 SeedFormatter.ToUIntSeed 得到）。
 */
/** C# RelicFactory.RollRarity：NextFloat 的固定阈值切分 */
function rollRelicRarity(rng: GameRng): string {
  const value = rng.nextFloat();
  if (value < 0.5) return 'Common';
  if (value < 0.83) return 'Uncommon';
  return 'Rare';
}

/**
 * 第一个商店的遗物槽。对应 MerchantInventory.CreateForNormalMerchant 的参数求值顺序：
 *   GetDefaultRelicEntries → RollRarity ×2（前两槽），第三槽固定 Shop
 *   然后逐个 new MerchantRelicEntry：PullFromBack 取货（不消耗 RNG）+ CalcCost（NextFloat ×1）
 * 药水与卡牌在其后，这里不需要。
 */
function shopRelicSlots(seedValue: bigint, buckets: Map<string, string[]>, slotIndex = 0): string[] {
  // PlayerRngSet：Seed = XXHash64(seed) + slotIndex，Shops = new Rng(Seed, "shops")
  const shops = new GameRng(seedValue + BigInt(slotIndex), 'shops');
  const rarities = [rollRelicRarity(shops), rollRelicRarity(shops), 'Shop'];
  const picked: string[] = [];
  for (const rarity of rarities) {
    const bucket = buckets.get(rarity) ?? [];
    const relic = bucket.length > 0 ? (bucket[bucket.length - 1] as string) : '';
    if (relic) bucket.pop();
    shops.nextDouble();   // CalcCost 里的 NextFloat(0.85f, 1.15f) 只消耗一次 NextDouble
    picked.push(relic);
  }
  return picked;
}

export function previewRun(
  world: World,
  seedValue: bigint,
  character: string,
  playerCount = 1,
): RunPreview {
  const upFront = new GameRng(seedValue, 'up_front');
  const playerBuckets = primeRelicShuffle(upFront, world, character, playerCount);

  const acts = resolveActs(world, seedValue);
  const sharedAssignments = assignSharedAncients(upFront, acts, world.sharedAncients);

  const results: ActPreview[] = [];
  const eventActs: EventActPreview[] = [];
  acts.forEach((act, index) => {
    const shared = sharedAssignments.get(index) ?? [];
    const { ancientId, events } = consumeAct(act, upFront, world, shared, playerCount);

    const eventLimit = mapUnknownCount(seedValue, act.number, act.name);
    eventActs.push({
      actNumber: act.number,
      actName: act.name,
      eventSequence: events,
      eventLimit,
      reachable: events.slice(0, eventLimit),
    });

    if (act.number < 2) return;

    // 事件 Rng = Rng(RunSeed + (IsShared ? 0 : slotIndex) + hash(事件id))
    // 单人时 slot 为 0，先古之民按共享事件处理
    const eventRng = new GameRng(seedValue, ancientId);
    results.push({
      actNumber: act.number,
      actName: act.name,
      ancientId,
      optionIds: generateAncientOptions(ancientId, eventRng, act.number - 1, character),
    });
  });

  return { seedValue, character, acts: results, eventActs, shopRelicIds: shopRelicSlots(seedValue, playerBuckets) };
}
