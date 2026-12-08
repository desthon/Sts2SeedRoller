/**
 * 运行时数据加载层。
 *
 * 数据不进 bundle：构建时由 scripts/copy-data.mjs 复制到 public/data/<version>/，
 * 这里按版本 fetch。所有请求带缓存，重复调用同一版本只发一次网络请求。
 */

import { ANCIENTS } from './ancients';
import { cleanDescription } from './text';

export interface CatalogItem {
  id: string;
  title: string;
}

export interface AncientOption {
  id: string;
  title: string;
  description: string;
}

export interface AncientInfo {
  id: string;
  nameZh: string;
  /** 该先古之民可出现的幕；DARV 这类通用先古之民会同时出现在第二、三幕 */
  actNumbers: number[];
  shared: boolean;
  options: AncientOption[];
}

export interface NeowOption {
  id: string;
  relicId: string;
  kind: string;
  title: string;
  description: string;
  note: string | null;
}

export interface ActInfo {
  number: number;
  name: string;
  nameZh: string;
  ancients: string[];
  /** 该幕事件池（PascalCase id） */
  events: string[];
}

export interface VersionData {
  version: string;
  acts: ActInfo[];
  sharedAncients: string[];
  ancients: AncientInfo[];
  act2Ancients: AncientInfo[];
  act3Ancients: AncientInfo[];
  /** 第一幕涅奥遗物选项（neow/options.json） */
  neow: NeowOption[];
  /** 卡牌 / 药水 / 遗物本地化目录（id → 中文名） */
  cards: CatalogItem[];
  potions: CatalogItem[];
  relics: CatalogItem[];
  optionById: Record<string, AncientOption>;
  /** 事件目录：acts.json 里的 PascalCase id → 中文名 */
  eventCatalog: CatalogItem[];
  /** 商店可能出现的遗物（Common/Uncommon/Rare/Shop） */
  shopRelicCatalog: CatalogItem[];
  hasPotionData: boolean;
  /** 数据层发现的问题，直接显示在 UI 上，避免静默丢数据 */
  warnings: string[];
  stats: {
    neowOptionCount: number;
    ancientOptionCount: number;
    cardCount: number;
    potionCount: number;
  };
}

export interface ManifestVersion {
  version: string;
  hasPotionData: boolean;
  missingRequired: string[];
  neowOptionCount?: number;
  ancientOptionCount?: number;
  actNumbers?: number[];
  sharedAncients?: string[];
}

const BASE = import.meta.env.BASE_URL;

function dataUrl(version: string, rel: string): string {
  return `${BASE}data/${version}/${rel}`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`读取失败 ${response.status} ${response.statusText}：${url}`);
  }
  return (await response.json()) as T;
}

async function fetchJsonOptional<T>(url: string): Promise<T | null> {
  try {
    return await fetchJson<T>(url);
  } catch {
    return null;
  }
}

interface LocalizationMap {
  [key: string]: string;
}

/** acts.json 的事件 id 是 PascalCase，本地化键是 UPPER_SNAKE */
function pascalToUpperSnake(text: string): string {
  return text.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '_').toUpperCase();
}

/** 把 `ID.title` / `ID.description` 形式的扁平本地化表还原成 id → 文本 */
function toCatalog(map: LocalizationMap): CatalogItem[] {
  const items: CatalogItem[] = [];
  for (const key of Object.keys(map)) {
    if (!key.endsWith('.title')) continue;
    const title = map[key];
    if (!title) continue;
    items.push({ id: key.slice(0, -'.title'.length), title });
  }
  items.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
  return items;
}

interface RawAncientOptionFile {
  options?: { id?: string; title?: string; description?: string }[];
}

interface RawNeowOptionFile {
  options?: {
    id?: string;
    relic_id?: string;
    kind?: string;
    title?: string;
    description?: string;
    note?: string | null;
  }[];
}

interface RawActsFile {
  acts?: { name?: string; number?: number; ancients?: string[]; events?: string[] }[];
  sharedAncients?: string[];
  sharedEvents?: string[];
}

function buildAncients(
  actsFile: RawActsFile,
  optionById: Record<string, AncientOption>,
  sharedAncients: string[],
  warnings: string[],
): { ancients: AncientInfo[]; act2: AncientInfo[]; act3: AncientInfo[] } {
  const byId = new Map<string, AncientInfo>();
  const actNumbersById = new Map<string, Set<number>>();

  for (const act of actsFile.acts ?? []) {
    if (typeof act.number !== 'number') continue;
    for (const ancientId of act.ancients ?? []) {
      const id = ancientId.toUpperCase();
      const set = actNumbersById.get(id) ?? new Set<number>();
      set.add(act.number);
      actNumbersById.set(id, set);
    }
  }

  for (const id of sharedAncients) {
    const key = id.toUpperCase();
    const set = actNumbersById.get(key) ?? new Set<number>();
    // 参考实现把通用先古之民同时挂到第二、三幕（AncientDisplayCatalog.AddAncientIfPresent）
    set.add(2);
    set.add(3);
    actNumbersById.set(key, set);
  }

  for (const [id, actNumbers] of actNumbersById) {
    const meta = ANCIENTS[id];
    const optionIds = meta?.optionIds ?? [];
    const options: AncientOption[] = [];
    for (const optionId of optionIds) {
      const option = optionById[optionId];
      if (option) {
        options.push(option);
      } else {
        // 映射表里有、但当前版本的 options.json 里没有 → 记录，不静默吞掉
        warnings.push(`${id} 的选项 ${optionId} 在 ${'options.json'} 中不存在`);
      }
    }
    byId.set(id, {
      id,
      nameZh: meta?.nameZh ?? id,
      actNumbers: [...actNumbers].sort(),
      shared: sharedAncients.some((s) => s.toUpperCase() === id),
      options,
    });
  }

  const all = [...byId.values()].sort((a, b) => {
    const actA = a.actNumbers[0] ?? 0;
    const actB = b.actNumbers[0] ?? 0;
    if (actA !== actB) return actA - actB;
    return a.id.localeCompare(b.id);
  });

  return {
    ancients: all,
    act2: all.filter((a) => a.actNumbers.includes(2)),
    act3: all.filter((a) => a.actNumbers.includes(3)),
  };
}

const versionCache = new Map<string, Promise<VersionData>>();

export function loadVersionData(version: string): Promise<VersionData> {
  const cached = versionCache.get(version);
  if (cached) return cached;

  const task = (async (): Promise<VersionData> => {
    const warnings: string[] = [];

    const [actsFile, optionFileRaw, optionFileZhs, neowFile, locActs, locCards, locRelics, locPotions, locEvents] =
      await Promise.all([
        fetchJson<RawActsFile>(dataUrl(version, 'sts2/acts.json')),
        fetchJsonOptional<RawAncientOptionFile>(dataUrl(version, 'ancients/options.json')),
        fetchJsonOptional<RawAncientOptionFile>(dataUrl(version, 'ancients/options.zhs.json')),
        fetchJson<RawNeowOptionFile>(dataUrl(version, 'neow/options.json')),
        fetchJsonOptional<LocalizationMap>(dataUrl(version, 'sts2/localization/zhs/acts.json')),
        fetchJsonOptional<LocalizationMap>(dataUrl(version, 'sts2/localization/zhs/cards.json')),
        fetchJsonOptional<LocalizationMap>(dataUrl(version, 'sts2/localization/zhs/relics.json')),
        fetchJsonOptional<LocalizationMap>(dataUrl(version, 'sts2/localization/zhs/potions.json')),
        fetchJsonOptional<LocalizationMap>(dataUrl(version, 'sts2/localization/zhs/events.json')),
      ]);

    // 先古之民选项：中文优先，缺失时回落英文
    const optionById: Record<string, AncientOption> = {};
    const englishById = new Map<string, AncientOption>();
    for (const item of optionFileRaw?.options ?? []) {
      if (!item.id) continue;
      englishById.set(item.id.toUpperCase(), {
        id: item.id.toUpperCase(),
        title: item.title ?? item.id,
        description: cleanDescription(item.description),
      });
    }
    for (const item of optionFileZhs?.options ?? []) {
      if (!item.id) continue;
      const id = item.id.toUpperCase();
      const fallback = englishById.get(id);
      optionById[id] = {
        id,
        title: item.title ?? fallback?.title ?? id,
        description: cleanDescription(item.description ?? fallback?.description),
      };
    }
    for (const [id, value] of englishById) {
      if (!optionById[id]) optionById[id] = value;
    }

    const sharedAncients = (actsFile.sharedAncients ?? []).map((s) => s.toUpperCase());
    const { ancients, act2, act3 } = buildAncients(actsFile, optionById, sharedAncients, warnings);

    // 没被任何先古之民映射覆盖的选项 id（版本更新新增时会出现）
    const mappedIds = new Set<string>();
    for (const meta of Object.values(ANCIENTS)) {
      for (const id of meta.optionIds) mappedIds.add(id);
    }
    const unmapped = Object.keys(optionById).filter((id) => !mappedIds.has(id));
    if (unmapped.length > 0) {
      warnings.push(`以下先古之民选项未归入任何先古之民，UI 不会展示：${unmapped.join(', ')}`);
    }

    const acts: ActInfo[] = (actsFile.acts ?? [])
      .filter((a) => typeof a.number === 'number' && a.name)
      .map((a) => {
        const name = a.name as string;
        const key = `${name.toUpperCase()}.title`;
        return {
          number: a.number as number,
          name,
          nameZh: locActs?.[key] ?? name,
          ancients: (a.ancients ?? []).map((x) => x.toUpperCase()),
          events: (a.events ?? []) as string[],
        };
      });



    const neow: NeowOption[] = (neowFile.options ?? [])
      .filter((o) => !!o.id)
      .map((o) => ({
        id: (o.id as string).toUpperCase(),
        relicId: (o.relic_id ?? o.id ?? '').toUpperCase(),
        kind: o.kind ?? '',
        title: o.title ?? (o.id as string),
        description: cleanDescription(o.description),
        note: o.note ?? null,
      }));

    // 卡牌/药水名优先取 neow/options.json 内嵌的 cards/potions（所有版本都有），
    // 缺失时回退到 localization 文件
    const neowRaw = neowFile as unknown as {
      cards?: { id: string; name: string }[];
      potions?: { id: string; name: string }[];
    };
    const cards = neowRaw.cards?.length
      ? neowRaw.cards.map((c) => ({ id: c.id, title: c.name }))
      : locCards
        ? toCatalog(locCards)
        : [];
    const relics = locRelics ? toCatalog(locRelics) : [];

    // 事件中文名：acts.json 用 PascalCase（WaterfallOfObviousSecrets），
    // localization 用 UPPER_SNAKE（WATERFALL_OF_OBVIOUS_SECRETS.title）
    const eventTitleById = new Map<string, string>();
    for (const key of Object.keys(locEvents ?? {})) {
      if (!key.endsWith('.title')) continue;
      eventTitleById.set(key.slice(0, -'.title'.length), locEvents?.[key] ?? '');
    }
    const allEventIds = new Set<string>([...(actsFile.sharedEvents ?? []) as string[]]);
    for (const a of actsFile.acts ?? []) {
      for (const id of (a.events ?? []) as string[]) allEventIds.add(id);
    }
    const eventCatalog: CatalogItem[] = [...allEventIds]
      .sort()
      .map((id) => ({
        id,
        title: eventTitleById.get(pascalToUpperSnake(id)) ?? id,
      }));

    const relicRarity = new Map<string, string>();
    for (const meta of (neowFile as unknown as { relicMetadata?: { id: string; rarity?: string }[] }).relicMetadata ?? []) {
      if (meta?.id) relicRarity.set(meta.id, meta.rarity ?? '');
    }
    const shopRarities = new Set(['Common', 'Uncommon', 'Rare', 'Shop']);
    const shopRelicCatalog: CatalogItem[] = relics
      .filter((relic) => shopRarities.has(relicRarity.get(relic.id) ?? ''))
      .map((relic) => ({ id: relic.id, title: relic.title }));
    const potions = neowRaw.potions?.length
      ? neowRaw.potions.map((p) => ({ id: p.id, title: p.name }))
      : locPotions
        ? toCatalog(locPotions)
        : [];
    const hasPotionData = potions.length > 0;

    if (!cards.length) warnings.push('缺少卡牌数据，卡牌多选不可用');
    if (!hasPotionData) {
      warnings.push('缺少药水数据，药水多选不可用');
    }

    return {
      version,
      acts,
      sharedAncients,
      ancients,
      act2Ancients: act2,
      act3Ancients: act3,
      neow,
      cards,
      potions,
      relics,
      eventCatalog,
      shopRelicCatalog,
      optionById,
      hasPotionData,
      warnings,
      stats: {
        neowOptionCount: neow.length,
        ancientOptionCount: Object.keys(optionById).length,
        cardCount: cards.length,
        potionCount: potions.length,
      },
    };
  })();

  versionCache.set(version, task);
  task.catch(() => versionCache.delete(version));
  return task;
}

export async function loadManifest(): Promise<ManifestVersion[]> {
  const manifest = await fetchJson<{ versions?: ManifestVersion[] }>(`${BASE}data/manifest.json`);
  return (manifest.versions ?? []).filter((v) => (v.missingRequired ?? []).length === 0);
}
