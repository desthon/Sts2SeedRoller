/**
 * 涅奥选项的具体奖励明细（卡牌 / 药水 / 遗物）。
 *
 * 对应 C# 侧 NeowRewardPreviewer 的 RollCards / RollPotions / GenerateScrollBoxBundles。
 * 每个选项用独立的 RNG 流，互不影响：
 *   - 多数选项走 new GameRng(runSeed + playerNetId, "rewards")
 *   - 生命药水袋走 new GameRng(runSeed, "combat_potion_generation")
 * 所以只算用户勾中的那几个选项不会破坏其他选项的结果。
 */

import { GameRng } from './rng';

export type CardRarity = 'Basic' | 'Common' | 'Uncommon' | 'Rare' | 'Ancient' | 'Status' | 'Curse' | 'None';
export type CardOddsType = 'Uniform' | 'RegularEncounter' | 'EliteEncounter' | 'BossEncounter' | 'Shop';
export type PotionRarity = 'Common' | 'Uncommon' | 'Rare' | 'Event';

export interface CardMeta {
  id: string;
  rarity: string;
  type?: string;
  multiplayerConstraint?: string;
  canBeGeneratedInCombat?: boolean;
}

export interface PotionMeta {
  id: string;
  rarity: string;
}

export interface NeowDataset {
  cardPools: Record<string, string[]>;
  colorlessCardPool: string[];
  potionPools: Record<string, string[]>;
  sharedPotionPool: string[];
  cardMetadata: CardMeta[];
  potionMetadata: PotionMeta[];
  /** id → 中文名，用于结果标签 */
  cardNames?: Record<string, string>;
  potionNames?: Record<string, string>;
}

export interface RewardContext {
  runSeed: bigint;
  character: string;
  playerCount: number;
  ascensionLevel: number;
}

export type RewardType = 'card' | 'potion' | 'relic';

export interface NeowReward {
  type: RewardType;
  id: string;
  /** 该奖励属于哪个分组，例如「卡牌奖励」「选项 1」 */
  group?: string;
}

const SCARCITY_ASCENSION_LEVEL = 10;

const BASIC_CARDS: Record<string, { strike: string; defend: string }> = {
  Ironclad: { strike: 'STRIKE_IRONCLAD', defend: 'DEFEND_IRONCLAD' },
  Silent: { strike: 'STRIKE_SILENT', defend: 'DEFEND_SILENT' },
  Defect: { strike: 'STRIKE_DEFECT', defend: 'DEFEND_DEFECT' },
  Necrobinder: { strike: 'STRIKE_NECROBINDER', defend: 'DEFEND_NECROBINDER' },
  Regent: { strike: 'STRIKE_REGENT', defend: 'DEFEND_REGENT' },
};

const CLAW_CARD_ID = 'CLAW';
const INJURY_CARD_ID = 'INJURY';

interface CardCandidate {
  id: string;
  rarity: CardRarity;
}

function rarityOdds(oddsType: CardOddsType, scarcityActive: boolean): { common: number; uncommon: number; rare: number } {
  switch (oddsType) {
    case 'RegularEncounter':
      return scarcityActive ? { common: 0.615, uncommon: 0.37, rare: 0.0149 } : { common: 0.6, uncommon: 0.37, rare: 0.03 };
    case 'EliteEncounter':
      return scarcityActive ? { common: 0.549, uncommon: 0.4, rare: 0.05 } : { common: 0.5, uncommon: 0.4, rare: 0.1 };
    case 'BossEncounter':
      return { common: 0, uncommon: 0, rare: 1 };
    case 'Shop':
      return scarcityActive ? { common: 0.585, uncommon: 0.37, rare: 0.045 } : { common: 0.54, uncommon: 0.37, rare: 0.09 };
    case 'Uniform':
      return { common: 1 / 3, uncommon: 1 / 3, rare: 1 / 3 };
    default:
      return { common: 1, uncommon: 0, rare: 0 };
  }
}

function rollCardRarity(rng: GameRng, oddsType: CardOddsType, scarcityActive: boolean): CardRarity {
  const odds = rarityOdds(oddsType, scarcityActive);
  const roll = rng.nextDouble();
  if (roll < odds.rare) return 'Rare';
  if (roll < odds.uncommon) return 'Uncommon';
  return 'Common';
}

function rarityRank(rarity: CardRarity): number {
  if (rarity === 'Common') return 0;
  if (rarity === 'Uncommon') return 1;
  if (rarity === 'Rare') return 2;
  return 3;
}

function nextHighestRarity(rarity: CardRarity): CardRarity {
  if (rarity === 'Basic') return 'Common';
  if (rarity === 'Common') return 'Uncommon';
  if (rarity === 'Uncommon') return 'Rare';
  return 'None';
}

function isCardAllowedForPlayer(meta: CardMeta, playerCount: number): boolean {
  const constraint = meta.multiplayerConstraint ?? 'None';
  if (playerCount <= 1 && constraint === 'MultiplayerOnly') return false;
  if (playerCount > 1 && constraint === 'SingleplayerOnly') return false;
  return true;
}

function pickUniformCard(rng: GameRng, candidates: CardCandidate[]): CardCandidate | undefined {
  let filtered = candidates.filter((c) => c.rarity !== 'Basic' && c.rarity !== 'Ancient');
  if (filtered.length === 0) filtered = candidates;
  if (filtered.length === 0) return undefined;
  return filtered[rng.nextInt(filtered.length)];
}

function pickWeightedCard(
  rng: GameRng,
  candidates: CardCandidate[],
  oddsType: CardOddsType,
  scarcityActive: boolean,
): CardCandidate | undefined {
  const allowed: CardRarity[] = [...new Set(
    candidates
      .map((c) => c.rarity)
      .filter((r) => r === 'Common' || r === 'Uncommon' || r === 'Rare'),
  )].sort((a, b) => rarityRank(a) - rarityRank(b));

  if (allowed.length === 0) return pickUniformCard(rng, candidates);

  let rarity = rollCardRarity(rng, oddsType, scarcityActive);
  let guard = 0;
  while (!allowed.includes(rarity) && rarity !== 'None' && guard < 3) {
    rarity = nextHighestRarity(rarity);
    guard += 1;
  }
  if (rarity === 'None') rarity = allowed[0] as CardRarity;

  let pool = candidates.filter((c) => c.rarity === rarity);
  if (pool.length === 0) pool = candidates;
  if (pool.length === 0) return undefined;
  return pool[rng.nextInt(pool.length)];
}

interface RollCardsOptions {
  predicate?: (meta: CardMeta) => boolean;
  simulateUpgradeRoll?: boolean;
}

function rollCards(
  rng: GameRng,
  pool: readonly string[],
  metaById: Map<string, CardMeta>,
  oddsType: CardOddsType,
  count: number,
  playerCount: number,
  scarcityActive: boolean,
  options: RollCardsOptions = {},
): string[] {
  const candidates: CardCandidate[] = [];
  for (const cardId of pool) {
    const meta = metaById.get(cardId);
    if (!meta) continue;
    if (!isCardAllowedForPlayer(meta, playerCount)) continue;
    if (options.predicate && !options.predicate(meta)) continue;
    candidates.push({ id: cardId, rarity: (meta.rarity as CardRarity) ?? 'None' });
  }

  if (candidates.length === 0 || count <= 0) return [];

  const results: string[] = [];
  const used = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    const available = candidates.filter((c) => !used.has(c.id));
    if (available.length === 0) break;

    const pick = oddsType === 'Uniform'
      ? pickUniformCard(rng, available)
      : pickWeightedCard(rng, available, oddsType, scarcityActive);
    if (!pick) break;

    results.push(pick.id);
    used.add(pick.id);

    if (options.simulateUpgradeRoll !== false) {
      rng.nextDouble();
    }
  }

  return results;
}

function rollPotionRarity(rng: GameRng): PotionRarity {
  const roll = rng.nextDouble();
  if (roll <= 0.1) return 'Rare';
  if (roll <= 0.35) return 'Uncommon';
  return 'Common';
}

function rollPotions(
  rng: GameRng,
  dataset: NeowDataset,
  character: string,
  count: number,
): string[] {
  const pool: string[] = [...(dataset.potionPools[character] ?? []), ...dataset.sharedPotionPool];
  const seen = new Set<string>();
  const candidates: { id: string; rarity: string }[] = [];
  for (const id of pool) {
    if (seen.has(id)) continue;
    seen.add(id);
    const meta = dataset.potionMetadata.find((p) => p.id === id);
    if (meta) candidates.push({ id, rarity: meta.rarity });
  }

  if (candidates.length === 0 || count <= 0) return [];

  const results: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (candidates.length === 0) break;
    const rarity = rollPotionRarity(rng);
    let options = candidates.filter((c) => c.rarity === rarity);
    if (options.length === 0) options = candidates;
    const pick = options[rng.nextInt(options.length)] as { id: string; rarity: string };
    results.push(pick.id);
    const index = candidates.findIndex((c) => c.id === pick.id);
    if (index >= 0) candidates.splice(index, 1);
  }

  return results;
}

/** 卷轴盒：两捆，每捆 2 张普通 + 1 张罕见；角色是 Defect 时每捆有 1% 概率变成三张爪击 */
function generateScrollBoxBundles(
  rng: GameRng,
  dataset: NeowDataset,
  metaById: Map<string, CardMeta>,
  character: string,
  playerCount: number,
): string[][] {
  const pool = dataset.cardPools[character] ?? [];
  if (pool.length === 0) return [];

  const commons: string[] = [];
  const uncommons: string[] = [];
  for (const cardId of pool) {
    const meta = metaById.get(cardId);
    if (!meta) continue;
    if (!isCardAllowedForPlayer(meta, playerCount)) continue;
    if (meta.rarity === 'Common') commons.push(cardId);
    else if (meta.rarity === 'Uncommon') uncommons.push(cardId);
  }

  if (commons.length === 0 || uncommons.length === 0) return [];

  const usedIds = new Set<string>();
  const bundles: string[][] = [];

  for (let i = 0; i < 2; i += 1) {
    if (character === 'Defect' && rng.nextInt(100) < 1) {
      bundles.push([CLAW_CARD_ID, CLAW_CARD_ID, CLAW_CARD_ID]);
      continue;
    }

    const picks: string[] = [];
    for (let commonIndex = 0; commonIndex < 2; commonIndex += 1) {
      const available = commons.filter((id) => !usedIds.has(id));
      if (available.length === 0) break;
      const pick = available[rng.nextInt(available.length)] as string;
      picks.push(pick);
      usedIds.add(pick);
    }

    const availableUncommons = uncommons.filter((id) => !usedIds.has(id));
    if (availableUncommons.length > 0) {
      const pick = availableUncommons[rng.nextInt(availableUncommons.length)] as string;
      picks.push(pick);
      usedIds.add(pick);
    }

    bundles.push(picks);
  }

  return bundles;
}

function rewardsRng(ctx: RewardContext): GameRng {
  // Player.InitializeSeed：PlayerRng.Seed = XXHash64(种子文本) + 玩家槽位；单人槽位为 0
  return new GameRng(ctx.runSeed, 'rewards');
}

function runRng(ctx: RewardContext, name: string): GameRng {
  return new GameRng(ctx.runSeed, name);
}

/**
 * 计算某个涅奥选项给出的卡牌/药水/遗物。
 * 与奖励无关的选项（纯金币、纯遗物等）返回空数组。
 */
export function buildNeowRewards(
  optionId: string,
  dataset: NeowDataset,
  ctx: RewardContext,
): NeowReward[] {
  const metaById = new Map<string, CardMeta>(dataset.cardMetadata.map((m) => [m.id, m]));
  const scarcityActive = ctx.ascensionLevel >= SCARCITY_ASCENSION_LEVEL;
  const pool = dataset.cardPools[ctx.character] ?? [];
  const out: NeowReward[] = [];

  const pushCards = (ids: string[], group: string) => {
    for (const id of ids) out.push({ type: 'card', id, group });
  };
  const pushPotions = (ids: string[], group: string) => {
    for (const id of ids) out.push({ type: 'potion', id, group });
  };

  switch (optionId.toUpperCase()) {
    case 'NEOWS_TORMENT':
      pushCards(['NEOWS_FURY'], '添加卡牌');
      break;

    case 'CURSED_PEARL':
      pushCards(['GREED'], '添加诅咒');
      break;

    case 'ARCANE_SCROLL': {
      if (pool.length === 0) break;
      const rng = rewardsRng(ctx);
      const cards = rollCards(rng, pool, metaById, 'Uniform', 1, ctx.playerCount, scarcityActive, {
        predicate: (m) => m.rarity === 'Rare',
        simulateUpgradeRoll: false,
      });
      pushCards(cards, '卡牌奖励');
      break;
    }

    case 'HEFTY_TABLET': {
      if (pool.length === 0) {
        pushCards([INJURY_CARD_ID], '诅咒');
        break;
      }
      const rng = rewardsRng(ctx);
      const cards = rollCards(rng, pool, metaById, 'Uniform', 3, ctx.playerCount, false, {
        predicate: (m) => m.rarity === 'Rare',
        simulateUpgradeRoll: false,
      });
      cards.forEach((id, index) => out.push({ type: 'card', id, group: `选项 ${index + 1}` }));
      pushCards([INJURY_CARD_ID], '诅咒');
      break;
    }

    case 'LEAD_PAPERWEIGHT': {
      if (dataset.colorlessCardPool.length === 0) break;
      const rng = rewardsRng(ctx);
      const cards = rollCards(rng, dataset.colorlessCardPool, metaById, 'RegularEncounter', 2, ctx.playerCount, scarcityActive);
      cards.forEach((id, index) => out.push({ type: 'card', id, group: `选项 ${index + 1}` }));
      break;
    }

    case 'MASSIVE_SCROLL': {
      const merged = [...new Set([...dataset.colorlessCardPool, ...pool])];
      if (merged.length === 0) break;
      const rng = rewardsRng(ctx);
      const cards = rollCards(rng, merged, metaById, 'RegularEncounter', 3, ctx.playerCount, scarcityActive, {
        predicate: (m) => (m.multiplayerConstraint ?? 'None') === 'MultiplayerOnly',
      });
      cards.forEach((id, index) => out.push({ type: 'card', id, group: `选项 ${index + 1}` }));
      break;
    }

    case 'LOST_COFFER': {
      if (pool.length === 0) break;
      const rng = rewardsRng(ctx);
      const cards = rollCards(rng, pool, metaById, 'RegularEncounter', 3, ctx.playerCount, scarcityActive);
      cards.forEach((id, index) => out.push({ type: 'card', id, group: `卡牌 ${index + 1}` }));
      const potion = rollPotions(rng, dataset, ctx.character, 1);
      pushPotions(potion, '药水奖励');
      break;
    }

    case 'SCROLL_BOXES': {
      const rng = rewardsRng(ctx);
      const bundles = generateScrollBoxBundles(rng, dataset, metaById, ctx.character, ctx.playerCount);
      bundles.forEach((bundle, index) => pushCards(bundle, `卡包 ${index + 1}`));
      break;
    }

    case 'PHIAL_HOLSTER': {
      const rng = runRng(ctx, 'combat_potion_generation');
      pushPotions(rollPotions(rng, dataset, ctx.character, 2), '药水奖励');
      break;
    }

    case 'LARGE_CAPSULE': {
      const basics = BASIC_CARDS[ctx.character];
      if (!basics) break;
      pushCards([basics.strike, basics.defend], '基础卡牌');
      break;
    }

    default:
      break;
  }

  return out;
}
