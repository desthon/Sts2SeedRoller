import type { RunConfig, FilterState, RollMode } from '../core/filter';
import { countCriteria } from '../core/filter';
import { isValidSeed, normalizeSeed } from '../core/search';
import type { VersionData } from '../data/loader';
import { charactersForVersion } from '../data/ancients';
import { GroupCard } from './GroupCard';
import { MultiSelect } from './MultiSelect';

interface ConfigPanelProps {
  versions: string[];
  version: string;
  onVersionChange: (version: string) => void;
  data: VersionData | null;
  loading: boolean;
  error: string | null;
  config: RunConfig;
  onConfigChange: (patch: Partial<RunConfig>) => void;
  filter: FilterState;
  onFilterChange: (patch: Partial<FilterState>) => void;
  onStart: () => void;
  running: boolean;
}

const ROLL_MODES: { id: RollMode; label: string; hint: string }[] = [
  { id: 'random', label: '随机', hint: '每个候选种子独立随机生成' },
  { id: 'sequential', label: '顺序递增', hint: '从起始种子按 32 进制递增扫描' },
  { id: 'stopOnHit', label: '命中即停', hint: '找到第一条命中就结束' },
];

export function ConfigPanel({
  versions,
  version,
  onVersionChange,
  data,
  loading,
  error,
  config,
  onConfigChange,
  filter,
  onFilterChange,
  onStart,
  running,
}: ConfigPanelProps) {
  const criteriaCount = countCriteria(filter);
  const seedInput = config.startSeed.trim();
  const seedInvalid = seedInput.length > 0 && !isValidSeed(seedInput);
  const seedIgnored = config.mode === 'random' && seedInput.length > 0;

  const act2 = data?.act2Ancients ?? [];
  const act3 = data?.act3Ancients ?? [];

  const act2Options =
    act2.find((ancient) => ancient.id === filter.act2Ancient)?.options ?? [];
  const act3Options =
    act3.find((ancient) => ancient.id === filter.act3Ancient)?.options ?? [];

  return (
    <aside className="config-panel">
      <header className="brand">
        <div className="brand__title">开局种子筛选器</div>
        <div className="brand__sub">Slay the Spire 2 · 纯前端界面</div>
      </header>

      <section className="card">
        <div className="field">
          <label className="field__label" htmlFor="version-select">
            游戏版本
          </label>
          <select
            id="version-select"
            className="input"
            value={version}
            onChange={(event) => onVersionChange(event.target.value)}
            disabled={running}
          >
            {versions.map((item) => (
              <option key={item} value={item}>
                {item}
                {item === '0.114.0' ? '（最新）' : ''}
              </option>
            ))}
          </select>
        </div>

        {loading && <p className="hint">数据加载中…</p>}
        {error && <p className="hint hint--error">数据加载失败：{error}</p>}

        {data && (
          <div className="data-stats">
            <span>涅奥选项 {data.stats.neowOptionCount}</span>
            <span>先古之民选项 {data.stats.ancientOptionCount}</span>
            <span>卡牌 {data.stats.cardCount}</span>
            <span className={data.hasPotionData ? '' : 'is-warn'}>
              药水 {data.hasPotionData ? data.stats.potionCount : '缺失'}
            </span>
          </div>
        )}

        {data && data.warnings.length > 0 && (
          <details className="data-warn">
            <summary>数据提示 {data.warnings.length} 条</summary>
            <ul>
              {data.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <div className="field-row">
          <div className="field">
            <label className="field__label" htmlFor="character-select">
              角色
            </label>
            <select
              id="character-select"
              className="input"
              value={config.character}
              onChange={(event) => onConfigChange({ character: event.target.value })}
              disabled={running}
            >
              {charactersForVersion(data?.version ?? '').map((character) => (
                <option key={character.id} value={character.id}>
                  {character.nameZh}（{character.id}）
                </option>
              ))}
            </select>
          </div>
          <div className="field field--narrow">
            <label className="field__label" htmlFor="ascension-select">
              进阶
            </label>
            <select
              id="ascension-select"
              className="input"
              value={config.ascension}
              onChange={(event) => onConfigChange({ ascension: Number(event.target.value) })}
              disabled={running}
            >
              {Array.from({ length: 11 }, (_, index) => index).map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </div>
          <div className="field field--narrow">
            <label className="field__label" htmlFor="players-select">
              玩家数
            </label>
            <select
              id="players-select"
              className="input"
              value={config.players}
              onChange={(event) => onConfigChange({ players: Number(event.target.value) })}
              disabled={running}
            >
              {[1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <span className="field__label">Roll 模式</span>
          <div className="segmented">
            {ROLL_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                title={mode.hint}
                className={`segmented__item ${config.mode === mode.id ? 'is-active' : ''}`}
                onClick={() => onConfigChange({ mode: mode.id })}
                disabled={running}
              >
                {mode.label}
              </button>
            ))}
          </div>
          <p className="hint">{ROLL_MODES.find((mode) => mode.id === config.mode)?.hint}</p>
        </div>

        <div className="field-row">
          <div className="field">
            <label className="field__label" htmlFor="count-input">
              扫描数量
            </label>
            <input
              id="count-input"
              className="input"
              type="number"
              min={1}
              step={100}
              value={config.count}
              onChange={(event) =>
                onConfigChange({ count: Math.max(1, Number(event.target.value) || 1) })
              }
              disabled={running}
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="start-seed-input">
              起始种子
            </label>
            <input
              id="start-seed-input"
              className={`input input--mono ${seedInvalid ? 'is-invalid' : ''}`}
              placeholder="留空则随机"
              value={config.startSeed}
              maxLength={12}
              onChange={(event) => onConfigChange({ startSeed: event.target.value.toUpperCase() })}
              disabled={running}
            />
          </div>
        </div>
        {seedInvalid && (
          <p className="hint hint--error">
            种子需为 {normalizeSeed(config.startSeed).length}/10 位，字符集 0-9 A-Z（不含 I、O）
          </p>
        )}
        {seedIgnored && !seedInvalid && <p className="hint">随机模式会忽略起始种子</p>}
      </section>

      <GroupCard
        title="第一幕 · 涅奥"
        subtitle="遗物 / 卡牌 / 药水"
        badge={
          filter.neowRelics.length + filter.neowCards.length + filter.neowPotions.length
        }
      >
        <MultiSelect
          label="遗物"
          items={(data?.neow ?? []).map((option) => ({
            id: option.relicId,
            title: option.title,
            description: option.description,
            meta: option.kind === 'Negative' ? '负面' : '正面',
          }))}
          selected={filter.neowRelics}
          onChange={(ids) => onFilterChange({ neowRelics: ids })}
          emptyHint="涅奥选项数据未加载"
          searchPlaceholder="搜索涅奥遗物…"
        />

        <MultiSelect
          label="卡牌"
          items={(data?.cards ?? []).map((card) => ({ id: card.id, title: card.title }))}
          selected={filter.neowCards}
          onChange={(ids) => onFilterChange({ neowCards: ids })}
          emptyHint="卡牌本地化数据未加载"
          searchPlaceholder="搜索卡牌名…"
          pageSize={30}
        />

        <MultiSelect
          label="药水"
          items={(data?.potions ?? []).map((potion) => ({ id: potion.id, title: potion.title }))}
          selected={filter.neowPotions}
          onChange={(ids) => onFilterChange({ neowPotions: ids })}
          emptyHint="该版本未提取药水数据（sts2/localization/zhs/potions.json 不存在）"
          searchPlaceholder="搜索药水名…"
        />
      </GroupCard>

      <AncientGroup
        title="第二幕 · 先古之民"
        ancients={act2}
        ancient={filter.act2Ancient}
        options={filter.act2Options}
        optionItems={act2Options}
        onAncientChange={(id) => onFilterChange({ act2Ancient: id, act2Options: [] })}
        onOptionsChange={(ids) => onFilterChange({ act2Options: ids })}
        disabled={!data}
      />

      <AncientGroup
        title="第三幕 · 先古之民"
        ancients={act3}
        ancient={filter.act3Ancient}
        options={filter.act3Options}
        optionItems={act3Options}
        onAncientChange={(id) => onFilterChange({ act3Ancient: id, act3Options: [] })}
        onOptionsChange={(ids) => onFilterChange({ act3Options: ids })}
        disabled={!data}
      />

      <GroupCard title="特殊事件" badge={filter.events.length} defaultOpen={false}>
        <MultiSelect
          label="要求出现的事件"
          items={(data?.eventCatalog ?? []).map((event) => ({ id: event.id, title: event.title }))}
          selected={filter.events}
          onChange={(ids) => onFilterChange({ events: ids })}
          emptyHint="该版本未提取事件数据"
          searchPlaceholder="搜索事件名…"
        />
      </GroupCard>

      <GroupCard title="第一个商店" badge={filter.shopRelics.length} defaultOpen={false}>
        <MultiSelect
          label="遗物（只算第一个商店的三个槽）"
          items={(data?.shopRelicCatalog ?? []).map((relic) => ({ id: relic.id, title: relic.title }))}
          selected={filter.shopRelics}
          onChange={(ids) => onFilterChange({ shopRelics: ids })}
          emptyHint="该版本未提取商店遗物数据"
          searchPlaceholder="搜索遗物名…"
        />
      </GroupCard>

      <div className="start-bar">
        <button
          type="button"
          className="btn btn--primary btn--block"
          disabled={criteriaCount === 0 || running || !data}
          onClick={onStart}
        >
          {running ? '搜索中…' : '开始搜索'}
        </button>
        {criteriaCount === 0 && <p className="hint hint--center">至少选择一个条件</p>}
      </div>
    </aside>
  );
}

interface AncientGroupProps {
  title: string;
  ancients: { id: string; nameZh: string; shared: boolean; options: { id: string }[] }[];
  ancient: string | null;
  options: string[];
  optionItems: { id: string; title: string; description: string }[];
  onAncientChange: (id: string | null) => void;
  onOptionsChange: (ids: string[]) => void;
  disabled: boolean;
}

function AncientGroup({
  title,
  ancients,
  ancient,
  options,
  optionItems,
  onAncientChange,
  onOptionsChange,
  disabled,
}: AncientGroupProps) {
  return (
    <GroupCard title={title} subtitle="先古之民单选 + 选项多选" badge={(ancient ? 1 : 0) + options.length}>
      <div className="field">
        <span className="field__label">先古之民</span>
        <div className="radio-chips">
          <button
            type="button"
            className={`radio-chip ${ancient === null ? 'is-active' : ''}`}
            onClick={() => onAncientChange(null)}
          >
            任意
          </button>
          {ancients.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`radio-chip ${ancient === item.id ? 'is-active' : ''}`}
              onClick={() => onAncientChange(item.id)}
              title={item.id}
            >
              {item.nameZh}
              {item.shared && <span className="radio-chip__tag">通用</span>}
            </button>
          ))}
          {disabled && <span className="hint">数据加载中…</span>}
        </div>
      </div>

      {ancient ? (
        <MultiSelect
          label="该先古之民的选项"
          items={optionItems.map((option) => ({
            id: option.id,
            title: option.title,
            description: option.description,
          }))}
          selected={options}
          onChange={onOptionsChange}
          showDescription
          searchPlaceholder="搜索选项…"
        />
      ) : (
        <p className="hint">选择先古之民后可筛选它的选项</p>
      )}
    </GroupCard>
  );
}
