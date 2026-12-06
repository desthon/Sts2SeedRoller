/**
 * 游戏文案清洗。
 *
 * 数据里的 description 是 SmartFormat 模板，直接渲染会露出 `{EnchantmentName}`
 * 和 `[gold]` 这类原始标记。这里做两层处理：
 *   1. 占位符：数值类给「若干」，名称类给中文名，条件/复数取第一个分支
 *   2. BBCode 标签：去掉，保留文字本身
 *
 * 种子预测拿不到运行时的具体数值（张数、金币数取决于玩家选择），
 * 所以数值一律显示「若干」，而不是编一个看起来精确的数。
 */

const ENERGY_ICON = '⚡';

/** 运行时才知道具体值的数量类占位符 */
const NUMERIC_VARS = new Set([
  'Cards',
  'Relics',
  'Block',
  'Combats',
  'CombatCount',
  'Gold',
  'MaxHp',
  'Turns',
  'Damage',
  'Curses',
  'Potions',
  'Rooms',
  'PotionSlots',
  'Sacrifices',
  'Wishes',
  'StrengthPower',
  'UpgradedCards',
  'Enchantments',
]);

/** 有确定中文说法的名称类占位符 */
const NAMED_VARS: Record<string, string> = {
  AncientCard: '先古卡牌',
  StarterCard: '初始卡牌',
  StarterRelic: '初始遗物',
  UpgradedRelic: '升级后的遗物',
  EnchantmentName: '附魔',
  // Swift 是附魔等级数字，前面的「迅捷」已经是附魔名，这里留空更通顺
  Swift: '',
};

/** 占位符整体替换，比逐字符清理更贴合原意 */
const SPECIAL_REPLACEMENTS: [RegExp, string][] = [
  [/[：:]\s*\{EnchantmentName\}/g, '（附魔种类自选）'],
  [/\{EnchantmentName\}/g, '附魔'],
];

function resolvePlaceholder(inner: string): string {
  const expr = inner.trim();
  if (!expr) return '';
  if (/energyIcons/i.test(expr)) return ENERGY_ICON;

  // {X:cond:甲|乙} 与 {X:plural:甲|乙} 都取第一个分支
  const branch = expr.match(/^[^:]+:(?:cond|plural):([\s\S]*)$/);
  if (branch) return branch[1]?.split('|')[0] ?? '';

  const key = expr.split('.')[0]?.split(':')[0]?.trim() ?? '';
  if (NUMERIC_VARS.has(key)) return '若干';
  return NAMED_VARS[key] ?? '';
}

export function cleanDescription(raw: string | undefined): string {
  if (!raw) return '';

  // 先去 BBCode：`：[purple]{EnchantmentName}[/purple]` 里的标签会挡住下面的整体替换
  let text = raw.replace(/\[\/?(?:gold|blue|red|purple|green|orange|white|gray|yellow)\]/gi, '');

  for (const [pattern, replacement] of SPECIAL_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  // 由内向外消解花括号：正则只匹配不含嵌套的片段，所以每轮都推进一层
  for (let round = 0; round < 12; round += 1) {
    const next = text.replace(/\{([^{}]*)\}/g, (_match, inner: string) => resolvePlaceholder(inner));
    if (next === text) break;
    text = next;
  }

  // 标签去掉后可能剩下空括号或悬空标点
  text = text.replace(/[：:]\s*([。，、；！？])/g, '$1');
  text = text.replace(/[（(]\s*[）)]/g, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}
