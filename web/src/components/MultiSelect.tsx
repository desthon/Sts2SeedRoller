import { useMemo, useState } from 'react';

export interface MultiSelectItem {
  id: string;
  title: string;
  description?: string;
  /** 右侧小标记，例如涅奥选项的 Positive / Negative */
  meta?: string;
}

interface MultiSelectProps {
  label: string;
  items: MultiSelectItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** 列表项是否显示描述（选项少、描述有价值时开；几百条卡牌时关） */
  showDescription?: boolean;
  /** 无数据时的提示文案 */
  emptyHint?: string;
  searchPlaceholder?: string;
  /** 初始渲染条数，超出后按需展开 */
  pageSize?: number;
}

export function MultiSelect({
  label,
  items,
  selected,
  onChange,
  showDescription = false,
  emptyHint = '暂无可选项',
  searchPlaceholder = '搜索…',
  pageSize = 40,
}: MultiSelectProps) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(pageSize);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) map.set(item.id, item.title);
    return map;
  }, [items]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(keyword) || item.id.toLowerCase().includes(keyword),
    );
  }, [items, query]);

  const visible = filtered.slice(0, limit);
  const selectedItems = selected.map((id) => ({ id, title: titleById.get(id) ?? id }));

  const toggle = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selected.filter((value) => value !== id));
    } else {
      onChange([...selected, id]);
    }
  };

  return (
    <div className="multiselect">
      <div className="multiselect__head">
        <span className="multiselect__label">{label}</span>
        <span className="multiselect__count">
          {selected.length > 0 ? `已选 ${selected.length}` : `${items.length} 项`}
        </span>
        {selected.length > 0 && (
          <button type="button" className="link-btn" onClick={() => onChange([])}>
            清空
          </button>
        )}
      </div>

      {selectedItems.length > 0 && (
        <div className="chips">
          {selectedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="chip"
              onClick={() => toggle(item.id)}
              title="点击移除"
            >
              <span>{item.title}</span>
              <span className="chip__x" aria-hidden="true">
                ×
              </span>
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <p className="empty-hint">{emptyHint}</p>
      ) : (
        <>
          {items.length > 10 && (
            <input
              className="input input--sm"
              value={query}
              placeholder={searchPlaceholder}
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(pageSize);
              }}
            />
          )}

          <ul className="option-list">
            {visible.map((item) => {
              const checked = selectedSet.has(item.id);
              return (
                <li key={item.id}>
                  <label className={`option-row ${checked ? 'is-checked' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(item.id)} />
                    <span className="option-row__main">
                      <span className="option-row__title">
                        {item.title}
                        {item.meta && <span className="option-row__meta">{item.meta}</span>}
                      </span>
                      {showDescription && item.description && (
                        <span className="option-row__desc" title={item.description}>
                          {item.description}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
            {visible.length === 0 && <li className="empty-hint">没有匹配的条目</li>}
          </ul>

          {filtered.length > visible.length && (
            <button
              type="button"
              className="link-btn link-btn--block"
              onClick={() => setLimit((value) => value + pageSize)}
            >
              还有 {filtered.length - visible.length} 项，展开更多
            </button>
          )}
        </>
      )}
    </div>
  );
}
