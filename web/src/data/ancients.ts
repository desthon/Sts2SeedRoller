/**
 * 先古之民静态目录。
 *
 * 为什么是静态常量而不是从 JSON 读：
 *   `data/<version>/ancients/options.json` 只给出 72 个选项的扁平列表，
 *   没有任何字段说明某个选项属于哪个先古之民；`acts.json` 只给出每一幕的先古之民 id 列表。
 *   先古之民 → 选项的归属关系在参考实现里也是硬编码的
 *   （src-ref/src/SeedUi/ViewModels/AncientDisplayCatalog.cs -> BuildDefinitions()），
 *   这里照抄同一份映射，保证与 C# 版一致。
 *
 * 维护提醒：游戏新增先古之民/选项时，options.json 会出现映射表里没有的 id。
 * loader 会把这类 id 收集成 unmappedOptions 警告，UI 会显示出来，不会静默丢弃。
 */

export interface AncientMeta {
  /** 与 acts.json 中 ancients 数组一致的 id */
  id: string;
  /** 中文名，取自参考实现 AncientDisplayCatalog.BuildDefinitions */
  nameZh: string;
  /** 英文名，取自参考实现同一处 */
  nameEn: string;
  /** 选项池（顺序与参考实现一致） */
  optionIds: string[];
}

export const ANCIENTS: Record<string, AncientMeta> = {
  NEOW: {
    id: 'NEOW',
    nameZh: '涅奥',
    nameEn: 'Neow',
    optionIds: [],
  },
  DARV: {
    id: 'DARV',
    nameZh: '达弗',
    nameEn: 'Darv',
    optionIds: [
      'ASTROLABE',
      'BLACK_STAR',
      'CALLING_BELL',
      'EMPTY_CAGE',
      'PANDORAS_BOX',
      'RUNIC_PYRAMID',
      'SNECKO_EYE',
      'ECTOPLASM',
      'SOZU',
      'PHILOSOPHERS_STONE',
      'VELVET_CHOKER',
      'DUSTY_TOME',
    ],
  },
  OROBAS: {
    id: 'OROBAS',
    nameZh: '欧洛巴斯',
    nameEn: 'Orobas',
    optionIds: [
      'ELECTRIC_SHRYMP',
      'GLASS_EYE',
      'SAND_CASTLE',
      'PRISMATIC_GEM',
      'SEA_GLASS',
      'ALCHEMICAL_COFFER',
      'DRIFTWOOD',
      'RADIANT_PEARL',
      'TOUCH_OF_OROBAS',
      'ARCHAIC_TOOTH',
    ],
  },
  PAEL: {
    id: 'PAEL',
    nameZh: '佩尔',
    nameEn: 'Pael',
    optionIds: [
      'PAELS_FLESH',
      'PAELS_HORN',
      'PAELS_TEARS',
      'PAELS_WING',
      'PAELS_CLAW',
      'PAELS_TOOTH',
      'PAELS_GROWTH',
      'PAELS_EYE',
      'PAELS_BLOOD',
      'PAELS_LEGION',
    ],
  },
  TEZCATARA: {
    id: 'TEZCATARA',
    nameZh: '特兹卡塔拉',
    nameEn: 'Tezcatara',
    optionIds: [
      'NUTRITIOUS_SOUP',
      'VERY_HOT_COCOA',
      'YUMMY_COOKIE',
      'BIIIG_HUG',
      'STORYBOOK',
      'SEAL_OF_GOLD',
      'TOASTY_MITTENS',
      'GOLDEN_COMPASS',
      'PUMPKIN_CANDLE',
      'TOY_BOX',
    ],
  },
  NONUPEIPE: {
    id: 'NONUPEIPE',
    nameZh: '诺奴佩普',
    nameEn: 'Nonupeipe',
    optionIds: [
      'BLESSED_ANTLER',
      'BRILLIANT_SCARF',
      'DELICATE_FROND',
      'DIAMOND_DIADEM',
      'FUR_COAT',
      'GLITTER',
      'JEWELRY_BOX',
      'LOOMING_FRUIT',
      'SIGNET_RING',
      'BEAUTIFUL_BRACELET',
    ],
  },
  TANX: {
    id: 'TANX',
    nameZh: '坦克斯',
    nameEn: 'Tanx',
    optionIds: [
      'CLAWS',
      'CROSSBOW',
      'IRON_CLUB',
      'MEAT_CLEAVER',
      'SAI',
      'SPIKED_GAUNTLETS',
      'TANXS_WHISTLE',
      'THROWING_AXE',
      'WAR_HAMMER',
      'TRI_BOOMERANG',
    ],
  },
  VAKUU: {
    id: 'VAKUU',
    nameZh: '瓦库',
    nameEn: 'Vakuu',
    optionIds: [
      'BLOOD_SOAKED_ROSE',
      'WHISPERING_EARRING',
      'FIDDLE',
      'PRESERVED_FOG',
      'SERE_TALON',
      'DISTINGUISHED_CAPE',
      'CHOICES_PARADOX',
      'MUSIC_BOX',
      'LORDS_PARASOL',
      'JEWELED_MASK',
    ],
  },
};

/**
 * 角色中文名，取自游戏本地化表 characters.json 的 `<ID>.title`。
 * since 是该角色首次出现的版本：愚者是 0.114.0 新增，旧版本选了也搜不出东西。
 */
export const CHARACTERS: { id: string; nameZh: string; since?: string }[] = [
  { id: 'Ironclad', nameZh: '铁甲战士' },
  { id: 'Silent', nameZh: '静默猎手' },
  { id: 'Defect', nameZh: '故障机器人' },
  { id: 'Necrobinder', nameZh: '亡灵契约师' },
  { id: 'Regent', nameZh: '储君' },
  { id: 'Fool', nameZh: '愚者', since: '0.114.0' },
];

function versionAtLeast(version: string, minimum: string): boolean {
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** 该版本可选的角色（愚者只在 0.114.0 及以后出现） */
export function charactersForVersion(version: string): typeof CHARACTERS {
  // 数据还没加载完时不猜版本，先只给基础角色
  if (!version) return CHARACTERS.filter((character) => !character.since);
  return CHARACTERS.filter((character) => !character.since || versionAtLeast(version, character.since));
}

export function getAncientName(id: string | undefined): string {
  if (!id) return '任意';
  const meta = ANCIENTS[id.toUpperCase()];
  return meta ? meta.nameZh : id;
}

export function getAncientLabel(id: string | undefined): string {
  if (!id) return '任意';
  const meta = ANCIENTS[id.toUpperCase()];
  return meta ? `${meta.nameZh}（${meta.id}）` : id;
}

export function getCharacterName(id: string): string {
  return CHARACTERS.find((c) => c.id === id)?.nameZh ?? id;
}
