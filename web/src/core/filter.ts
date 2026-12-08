import type { SearchRequest } from '../core/search';
import type { VersionData } from '../data/loader';

export type RollMode = 'random' | 'sequential' | 'stopOnHit';

export interface RunConfig {
  character: string;
  ascension: number;
  players: number;
  mode: RollMode;
  count: number;
  startSeed: string;
}

export interface FilterState {
  neowRelics: string[];
  neowCards: string[];
  neowPotions: string[];
  act2Ancient: string | null;
  act2Options: string[];
  act3Ancient: string | null;
  act3Options: string[];
  /** 要求出现的事件（PascalCase id） */
  events: string[];
  /** 要求第一个商店三个遗物槽里出现的遗物 */
  shopRelics: string[];
}

export const DEFAULT_RUN_CONFIG: RunConfig = {
  character: 'Ironclad',
  ascension: 0,
  players: 1,
  mode: 'random',
  count: 1000,
  startSeed: '',
};

export const EMPTY_FILTER: FilterState = {
  neowRelics: [],
  neowCards: [],
  neowPotions: [],
  act2Ancient: null,
  act2Options: [],
  act3Ancient: null,
  act3Options: [],
  events: [],
  shopRelics: [],
};

/** 已选条件条数，用于按钮禁用与"至少选择一个条件"提示 */
export function countCriteria(filter: FilterState): number {
  return (
    filter.neowRelics.length +
    filter.neowCards.length +
    filter.neowPotions.length +
    (filter.act2Ancient ? 1 : 0) +
    filter.act2Options.length +
    (filter.act3Ancient ? 1 : 0) +
    filter.act3Options.length +
    filter.events.length +
    filter.shopRelics.length
  );
}

/**
 * 版本切换后裁剪掉新版本里不存在的选择。
 * 例如 0.103.2 之前的涅奥选项池里没有 FISHING_ROD，切到旧版本时该选择必须消失，
 * 否则会带着一个算法层无法识别的 id 去搜。
 */
export function pruneFilter(filter: FilterState, data: VersionData): FilterState {
  const relicIds = new Set(data.neow.map((o) => o.relicId));
  const cardIds = new Set(data.cards.map((c) => c.id));
  const potionIds = new Set(data.potions.map((p) => p.id));

  const act2 = data.act2Ancients.find((a) => a.id === filter.act2Ancient);
  const act3 = data.act3Ancients.find((a) => a.id === filter.act3Ancient);
  const act2OptionIds = new Set((act2?.options ?? []).map((o) => o.id));
  const act3OptionIds = new Set((act3?.options ?? []).map((o) => o.id));
  const eventIds = new Set(data.eventCatalog.map((e) => e.id));
  const shopRelicIds = new Set(data.shopRelicCatalog.map((r) => r.id));

  return {
    neowRelics: filter.neowRelics.filter((id) => relicIds.has(id)),
    neowCards: filter.neowCards.filter((id) => cardIds.has(id)),
    neowPotions: filter.neowPotions.filter((id) => potionIds.has(id)),
    act2Ancient: act2 ? filter.act2Ancient : null,
    act2Options: filter.act2Options.filter((id) => act2OptionIds.has(id)),
    act3Ancient: act3 ? filter.act3Ancient : null,
    act3Options: filter.act3Options.filter((id) => act3OptionIds.has(id)),
    events: filter.events.filter((id) => eventIds.has(id)),
    shopRelics: filter.shopRelics.filter((id) => shopRelicIds.has(id)),
  };
}

/** UI 状态 → 算法层入参 */
export function toSearchRequest(
  version: string,
  config: RunConfig,
  filter: FilterState,
): SearchRequest {
  const request: SearchRequest = {
    version,
    character: config.character,
    ascension: config.ascension,
    players: config.players,
    mode: config.mode,
    count: config.count,
  };

  const startSeed = config.startSeed.trim();
  if (startSeed) request.startSeed = startSeed;

  if (filter.neowRelics.length || filter.neowCards.length || filter.neowPotions.length) {
    request.neow = {
      relics: filter.neowRelics,
      cards: filter.neowCards,
      potions: filter.neowPotions,
    };
  }

  if (filter.act2Ancient || filter.act2Options.length) {
    request.act2 = {
      options: filter.act2Options,
      ...(filter.act2Ancient ? { ancient: filter.act2Ancient } : {}),
    };
  }

  if (filter.act3Ancient || filter.act3Options.length) {
    request.act3 = {
      options: filter.act3Options,
      ...(filter.act3Ancient ? { ancient: filter.act3Ancient } : {}),
    };
  }

  if (filter.events.length) request.events = filter.events;
  if (filter.shopRelics.length) request.shopRelics = filter.shopRelics;

  return request;
}
