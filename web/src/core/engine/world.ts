/**
 * 算法层的数据视图。
 *
 * 直接读 extract-root/data/<version>/sts2/acts.json（构建时复制到 public/data），
 * 与 C# 侧 Sts2WorldData 的 Sts2ActBlueprint 划分规则保持一致：
 *   weak    = roomType === 'Monster' && isWeak
 *   regular = roomType === 'Monster' && !isWeak
 *   elite   = roomType === 'Elite'
 *   boss    = roomType === 'Boss'
 */

import type { NeowDataset } from './neowRewards';

export type RelicRarity = 'Common' | 'Uncommon' | 'Rare' | 'Shop' | 'Ancient' | 'Event' | 'Starter' | 'None';

export interface EncounterMeta {
  roomType: string;
  isWeak: boolean;
  tags: string[];
}

export interface Encounter {
  id: string;
  roomType: string;
  isWeak: boolean;
  tags: string[];
}

export interface ActBlueprint {
  name: string;
  number: number;
  baseRooms: number;
  weakRooms: number;
  events: string[];
  ancientIds: string[];
  weak: Encounter[];
  regular: Encounter[];
  elite: Encounter[];
  boss: Encounter[];
}

export interface RelicPools {
  sharedSequence: string[];
  characters: Record<string, string[]>;
  rarities: Record<string, string>;
}

export interface World {
  version: string;
  acts: ActBlueprint[];
  sharedEvents: string[];
  sharedAncients: string[];
  relicPools: RelicPools;
  encounterById: Record<string, EncounterMeta>;
}

interface RawActsFile {
  acts: {
    name: string;
    number: number;
    baseRooms: number;
    weakRooms: number;
    events: string[];
    encounters: string[];
    ancients: string[];
  }[];
  encounters: Record<string, EncounterMeta>;
  sharedEvents: string[];
  sharedAncients: string[];
  relicPools: RelicPools;
}

const cache = new Map<string, Promise<World>>();

function toEncounter(id: string, meta: EncounterMeta): Encounter {
  return {
    id,
    roomType: meta.roomType,
    isWeak: meta.isWeak,
    tags: meta.tags ?? [],
  };
}

export function buildWorld(version: string, raw: RawActsFile): World {
  const acts: ActBlueprint[] = raw.acts.map((act) => {
    const ordered = act.encounters.map((id) => {
      const meta = raw.encounters[id];
      if (!meta) {
        throw new Error(`版本 ${version} 缺少遭遇 ${id} 的元数据`);
      }
      return toEncounter(id, meta);
    });

    const isMonster = (e: Encounter) => e.roomType.toLowerCase() === 'monster';

    return {
      name: act.name,
      number: act.number,
      baseRooms: act.baseRooms,
      weakRooms: act.weakRooms,
      events: act.events,
      ancientIds: act.ancients.map((id) => id.toUpperCase()),
      weak: ordered.filter((e) => isMonster(e) && e.isWeak),
      regular: ordered.filter((e) => isMonster(e) && !e.isWeak),
      elite: ordered.filter((e) => e.roomType.toLowerCase() === 'elite'),
      boss: ordered.filter((e) => e.roomType.toLowerCase() === 'boss'),
    };
  });

  return {
    version,
    acts,
    sharedEvents: raw.sharedEvents ?? [],
    sharedAncients: (raw.sharedAncients ?? []).map((id) => id.toUpperCase()),
    relicPools: raw.relicPools,
    encounterById: raw.encounters,
  };
}

export function loadWorld(version: string, baseUrl?: string): Promise<World> {
  const key = `${baseUrl ?? import.meta.env.BASE_URL}::${version}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const task = (async () => {
    // baseUrl 由主线程传入绝对地址；Worker 里 import.meta.env.BASE_URL 是 './'，
    // 相对的是 worker 脚本自身（/assets/），直接用会 404
    const url = `${baseUrl ?? import.meta.env.BASE_URL}data/${version}/sts2/acts.json`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`无法加载 ${version} 的 acts.json（HTTP ${response.status}）`);
    }
    const raw = (await response.json()) as RawActsFile;
    return buildWorld(version, raw);
  })();

  cache.set(key, task);
  return task;
}

/** 已打包进 public/data 的版本列表由 manifest 提供，这里只做兜底排序用 */
export const KNOWN_VERSIONS = ['0.114.0', '0.107.1', '0.106.1', '0.105.1', '0.103.2', '0.99.1'] as const;

/* ------------------------------------------------------------------ */
/* 涅奥奖励数据：卡池 / 卡牌稀有度 / 药水池                             */
/* ------------------------------------------------------------------ */

const neowCache = new Map<string, Promise<NeowDataset>>();

/**
 * 加载 neow/options.json 里除选项列表之外的奖励数据。
 * 卡牌与药水条件靠这些池子和稀有度表才能算出具体给了哪张牌。
 */
export function loadNeowDataset(version: string, baseUrl?: string): Promise<NeowDataset> {
  const key = `${baseUrl ?? import.meta.env.BASE_URL}::${version}`;
  const hit = neowCache.get(key);
  if (hit) return hit;

  const task = (async () => {
    const url = `${baseUrl ?? import.meta.env.BASE_URL}data/${version}/neow/options.json`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`无法加载 ${version} 的 neow/options.json（HTTP ${response.status}）`);
    }
    const raw = (await response.json()) as Partial<NeowDataset> & {
      cards?: { id: string; name: string }[];
      potions?: { id: string; name: string }[];
    };
    return {
      cardPools: raw.cardPools ?? {},
      colorlessCardPool: raw.colorlessCardPool ?? [],
      potionPools: raw.potionPools ?? {},
      sharedPotionPool: raw.sharedPotionPool ?? [],
      cardMetadata: raw.cardMetadata ?? [],
      potionMetadata: raw.potionMetadata ?? [],
      cardNames: Object.fromEntries((raw.cards ?? []).map((c) => [c.id, c.name])),
      potionNames: Object.fromEntries((raw.potions ?? []).map((p) => [p.id, p.name])),
    } satisfies NeowDataset;
  })();

  neowCache.set(key, task);
  return task;
}
