/**
 * 第一幕涅奥（Neow）三选一的开局选项。
 *
 * 对应 C# 侧 SeedModel/Neow/NeowGenerator.cs 的 Generate：
 *   neowSeed = runSeed + playerNetId + hash("NEOW")
 *   1) 从负面池抽 1 个
 *   2) 用负面结果裁剪正面池，并按 rng.NextBool() 追加三对二选一
 *   3) 洗正面池取前 2 个
 * 结果顺序为 [正面1, 正面2, 负面]。
 */

import { GameRng } from './rng';

/** hash("NEOW")，C# 侧 NeowGenerationContext.NeowEventHash */
const NEOW_EVENT_HASH = 348630327;
const DEFAULT_PLAYER_NET_ID = 1;

const BASE_POSITIVE = [
  'ARCANE_SCROLL',
  'BOOMING_CONCH',
  'POMANDER',
  'GOLDEN_PEARL',
  'LEAD_PAPERWEIGHT',
  'NEW_LEAF',
  'NEOWS_TORMENT',
  'PRECISE_SCISSORS',
  'LOST_COFFER',
];

const BASE_NEGATIVE = ['CURSED_PEARL', 'LARGE_CAPSULE', 'LEAFY_POULTICE', 'PRECARIOUS_SHEARS'];

const MODERN_POSITIVE = [
  'ARCANE_SCROLL',
  'BOOMING_CONCH',
  'FISHING_ROD',
  'GOLDEN_PEARL',
  'KALEIDOSCOPE',
  'LEAD_PAPERWEIGHT',
  'LOST_COFFER',
  'MASSIVE_SCROLL',
  'NEOWS_TORMENT',
  'NEW_LEAF',
  'PHIAL_HOLSTER',
  'PRECISE_SCISSORS',
  'SILKEN_TRESS',
  'WINGED_BOOTS',
];

const MODERN_NEGATIVE = [
  'CURSED_PEARL',
  'HEFTY_TABLET',
  'LARGE_CAPSULE',
  'LEAFY_POULTICE',
  'NEOWS_BONES',
  'PRECARIOUS_SHEARS',
  'SILVER_CRUCIBLE',
];

const V01061_POSITIVE = [
  'ARCANE_SCROLL',
  'BOOMING_CONCH',
  'FISHING_ROD',
  'GOLDEN_PEARL',
  'KALEIDOSCOPE',
  'LEAD_PAPERWEIGHT',
  'LOST_COFFER',
  'MASSIVE_SCROLL',
  'NEOWS_TORMENT',
  'NEW_LEAF',
  'PHIAL_HOLSTER',
  'PRECISE_SCISSORS',
  'SCROLL_BOXES',
  'WINGED_BOOTS',
];

/**
 * 0.106.1 起的负面池，顺序照 Neow.cs 的 CurseOptions（顺序即 NextItem 的索引，不能重排）：
 * CursedPearl, DowsingRod, HeftyTablet, LargeCapsule, LeafyPoultice,
 * NeowsBones, NeowsSacrifice, PrecariousShears, SilkenTress, SilverCrucible
 */
const V01061_NEGATIVE = [
  'CURSED_PEARL',
  'DOWSING_ROD',
  'HEFTY_TABLET',
  'LARGE_CAPSULE',
  'LEAFY_POULTICE',
  'NEOWS_BONES',
  'NEOWS_SACRIFICE',
  'PRECARIOUS_SHEARS',
  'SILKEN_TRESS',
  'SILVER_CRUCIBLE',
];

function parseVersion(version: string): [number, number, number] {
  const parts = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

function atLeast(version: string, target: [number, number, number]): boolean {
  const [a1, a2, a3] = parseVersion(version);
  const [b1, b2, b3] = target;
  if (a1 !== b1) return a1 > b1;
  if (a2 !== b2) return a2 > b2;
  return a3 >= b3;
}

/** 0.103.2 起改用新版池；0.106.1 起再换一次（SCROLL_BOXES 进正面池、SILKEN_TRESS 进负面池） */
export function neowRulesVersion(version: string): 'base' | 'modern' | 'v01061' {
  if (atLeast(version, [0, 106, 1])) return 'v01061';
  if (atLeast(version, [0, 103, 2])) return 'modern';
  return 'base';
}

export interface NeowOptionsResult {
  /** 顺序与游戏内一致：[正面, 正面, 负面] */
  optionIds: string[];
  positiveIds: string[];
  negativeId: string;
}

/**
 * 生成某个种子的涅奥三选一。
 * @param runSeed 种子的 32 位数值
 * @param version 游戏版本，决定用哪套选项池
 * @param playerCount 玩家人数
 * @param scrollBoxesEligible 是否解锁了卷轴盒（默认 true）
 */
export function generateNeowOptions(
  runSeed: number,
  version: string,
  playerCount = 1,
  scrollBoxesEligible = true,
): NeowOptionsResult {
  const rules = neowRulesVersion(version);
  const neowSeed = (runSeed + DEFAULT_PLAYER_NET_ID + NEOW_EVENT_HASH) >>> 0;
  const rng = new GameRng(neowSeed);

  // 1) 负面池
  let negativePool: string[];
  if (rules === 'v01061') {
    negativePool = [...V01061_NEGATIVE];
    if (playerCount > 1) negativePool = negativePool.filter((id) => id !== 'SILVER_CRUCIBLE');
  } else if (rules === 'modern') {
    negativePool = [...MODERN_NEGATIVE];
    if (scrollBoxesEligible) negativePool.push('SCROLL_BOXES');
    if (playerCount > 1) negativePool = negativePool.filter((id) => id !== 'SILVER_CRUCIBLE');
  } else {
    negativePool = [...BASE_NEGATIVE];
    if (scrollBoxesEligible) negativePool.push('SCROLL_BOXES');
    if (playerCount === 1) negativePool.push('SILVER_CRUCIBLE');
  }

  const negativeId = rng.nextItem(negativePool);
  if (negativeId === undefined) {
    return { optionIds: [], positiveIds: [], negativeId: '' };
  }

  // 2) 正面池
  let positivePool: string[];
  if (rules === 'v01061' || rules === 'modern') {
    positivePool = [...(rules === 'v01061' ? V01061_POSITIVE : MODERN_POSITIVE)];
    if (playerCount <= 1) positivePool = positivePool.filter((id) => id !== 'MASSIVE_SCROLL');
    if (negativeId === 'CURSED_PEARL') positivePool = positivePool.filter((id) => id !== 'GOLDEN_PEARL');
    if (negativeId === 'HEFTY_TABLET') positivePool = positivePool.filter((id) => id !== 'ARCANE_SCROLL');
    if (negativeId === 'LEAFY_POULTICE') positivePool = positivePool.filter((id) => id !== 'NEW_LEAF');
    if (negativeId === 'PRECARIOUS_SHEARS') positivePool = positivePool.filter((id) => id !== 'PRECISE_SCISSORS');
    // 涅奥的牺牲会同时吃掉药瓶皮套和失物盒
    if (negativeId === 'NEOWS_SACRIFICE') {
      positivePool = positivePool.filter((id) => id !== 'PHIAL_HOLSTER' && id !== 'LOST_COFFER');
    }
    if (negativeId !== 'LARGE_CAPSULE') positivePool.push(rng.nextBool() ? 'LAVA_ROCK' : 'SMALL_CAPSULE');
    positivePool.push(rng.nextBool() ? 'NUTRITIOUS_OYSTER' : 'STONE_HUMIDIFIER');
    positivePool.push(rng.nextBool() ? 'NEOWS_TALISMAN' : 'POMANDER');
  } else {
    positivePool = [...BASE_POSITIVE];
    if (negativeId === 'CURSED_PEARL') positivePool = positivePool.filter((id) => id !== 'GOLDEN_PEARL');
    if (negativeId === 'PRECARIOUS_SHEARS') positivePool = positivePool.filter((id) => id !== 'PRECISE_SCISSORS');
    if (negativeId === 'LEAFY_POULTICE') positivePool = positivePool.filter((id) => id !== 'NEW_LEAF');
    if (playerCount > 1) positivePool.push('MASSIVE_SCROLL');
    if (negativeId !== 'LARGE_CAPSULE') positivePool.push(rng.nextBool() ? 'LAVA_ROCK' : 'SMALL_CAPSULE');
    positivePool.push(rng.nextBool() ? 'NUTRITIOUS_OYSTER' : 'STONE_HUMIDIFIER');
  }

  // 3) 洗正面池取前两个
  rng.shuffle(positivePool);
  const positiveIds = positivePool.slice(0, 2);

  return {
    optionIds: [...positiveIds, negativeId],
    positiveIds,
    negativeId,
  };
}
