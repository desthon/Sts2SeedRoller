import { useEffect, useState } from 'react';
import type { SeedResult } from '../core/search';
import type { RunConfig } from '../core/filter';
import type { VersionData } from '../data/loader';
import { getAncientName, getAncientLabel, getCharacterName } from '../data/ancients';

interface SeedDetailProps {
  result: SeedResult;
  config: RunConfig;
  data: VersionData | null;
  onClose: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 非 HTTPS / 无剪贴板权限时回落
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

function optionTitle(data: VersionData | null, id: string): string {
  return data?.optionById[id]?.title ?? id;
}

function optionDescription(data: VersionData | null, id: string): string {
  return data?.optionById[id]?.description ?? '';
}

/** 涅奥选项（第一幕）走的是 neow 列表，不是先古之民那张表 */
function neowOption(data: VersionData | null, id: string) {
  return data?.neow.find((option) => option.relicId === id || option.id === id);
}

function neowTitle(data: VersionData | null, id: string): string {
  return neowOption(data, id)?.title ?? id;
}

function neowDescription(data: VersionData | null, id: string): string {
  return neowOption(data, id)?.description ?? '';
}

function rewardTitle(data: VersionData | null, type: string, id: string): string {
  if (type === 'card') return data?.cards.find((card) => card.id === id)?.title ?? id;
  if (type === 'potion') return data?.potions.find((potion) => potion.id === id)?.title ?? id;
  return data?.relics.find((relic) => relic.id === id)?.title ?? id;
}

function eventTitle(data: VersionData | null, id: string): string {
  return data?.eventCatalog.find((event) => event.id === id)?.title ?? id;
}

export function SeedDetail({ result, config, data, onClose }: SeedDetailProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [result.seed]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    const ok = await copyText(result.seed);
    setCopied(ok);
  };

  return (
    <div className="detail">
      <header className="detail__head">
        <span className="detail__title">种子详情</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭详情">
          ×
        </button>
      </header>

      <div className="detail__seed">
        <code className="seed-text seed-text--lg">{result.seed}</code>
        <button type="button" className="btn btn--ghost btn--sm" onClick={handleCopy}>
          {copied ? '已复制' : '复制种子'}
        </button>
      </div>

      <dl className="detail__meta">
        <div>
          <dt>角色</dt>
          <dd>
            {getCharacterName(config.character)}（{config.character}）
          </dd>
        </div>
        <div>
          <dt>进阶</dt>
          <dd>{config.ascension}</dd>
        </div>
        <div>
          <dt>玩家数</dt>
          <dd>{config.players}</dd>
        </div>
      </dl>

      <details className="act-block" open>
        <summary>
          <span className="act-block__label">第一幕 · 涅奥</span>
          <span className="act-block__value">
            {result.act1 ? `${result.act1.options.length} 个选项` : '未返回'}
          </span>
        </summary>
        {result.act1 ? (
          <ul className="option-detail">
            {result.act1.options.map((optionId) => {
              const rewards = result.act1?.rewards.filter((reward) => reward.optionId === optionId) ?? [];
              const optionMatched = result.act1?.matchedOptions?.includes(optionId) ?? false;
              return (
                <li key={optionId} className={optionMatched ? 'is-matched' : undefined}>
                  <span className="option-detail__title">
                    {neowTitle(data, optionId)}
                    {optionMatched && <span className="match-badge">命中</span>}
                  </span>
                  <span className="option-detail__id">{optionId}</span>
                  {neowDescription(data, optionId) && (
                    <span className="option-detail__desc">{neowDescription(data, optionId)}</span>
                  )}
                  {rewards.length > 0 && (
                    <ul className="reward-detail">
                      {rewards.map((reward, index) => (
                        <li
                          key={`${reward.type}-${reward.id}-${index}`}
                          className={reward.matched ? 'is-matched' : undefined}
                        >
                          {reward.group && <span className="reward-detail__group">{reward.group}：</span>}
                          <span className="reward-detail__name">{rewardTitle(data, reward.type, reward.id)}</span>
                          <span className="reward-detail__id">{reward.id}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="hint">本次结果未带第一幕明细</p>
        )}
      </details>

      <details className="act-block" open>
        <summary>
          <span className="act-block__label">第二幕 · 先古之民</span>
          <span className="act-block__value">
            {result.act2Ancient ? getAncientName(result.act2Ancient) : '未返回'}
          </span>
        </summary>
        <p className="act-block__id">{getAncientLabel(result.act2Ancient)}</p>
        <ul className="option-detail">
          {(result.act2Options ?? []).map((id) => (
            <li key={id}>
              <span className="option-detail__title">{optionTitle(data, id)}</span>
              <span className="option-detail__id">{id}</span>
              {optionDescription(data, id) && (
                <span className="option-detail__desc">{optionDescription(data, id)}</span>
              )}
            </li>
          ))}
          {(result.act2Options ?? []).length === 0 && <li className="hint">无选项数据</li>}
        </ul>
      </details>

      <details className="act-block" open>
        <summary>
          <span className="act-block__label">第三幕 · 先古之民</span>
          <span className="act-block__value">
            {result.act3Ancient ? getAncientName(result.act3Ancient) : '未返回'}
          </span>
        </summary>
        <p className="act-block__id">{getAncientLabel(result.act3Ancient)}</p>
        <ul className="option-detail">
          {(result.act3Options ?? []).map((id) => (
            <li key={id}>
              <span className="option-detail__title">{optionTitle(data, id)}</span>
              <span className="option-detail__id">{id}</span>
              {optionDescription(data, id) && (
                <span className="option-detail__desc">{optionDescription(data, id)}</span>
              )}
            </li>
          ))}
          {(result.act3Options ?? []).length === 0 && <li className="hint">无选项数据</li>}
        </ul>
      </details>

      {(result.eventActs ?? []).length > 0 && (
        <details className="detail__block" open>
          <summary>特殊事件可达范围</summary>
          <ul className="detail__list">
            {(result.eventActs ?? []).map((act) => (
              <li key={act.actNumber}>
                <span className="act-block__label">
                  第{act.actNumber}幕 · {act.actName}
                </span>
                <span className="hint">
                  洗牌后前 {act.reachable.length} 个会出现，共 {act.reachable.length} 个可达
                </span>
                <ul>
                  {act.reachable.map((id) => (
                    <li key={id} className={eventTitle(data, id) !== id ? 'is-known' : undefined}>
                      {eventTitle(data, id)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}

      {(result.shopRelicIds ?? []).length > 0 && (
        <details className="detail__block" open>
          <summary>第一个商店</summary>
          <ul className="detail__list">
            {(result.shopRelicIds ?? []).map((id, index) => (
              <li key={`${id}-${index}`}>
                <span className="act-block__label">第{index + 1}槽</span>
                {id ? rewardTitle(data, 'relic', id) : <span className="hint">该稀有度池已空</span>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="detail__matched">
        <span className="detail__matched-label">命中条件</span>
        <div className="tags">
          {result.matched.map((label) => (
            <span key={label} className="tag tag--hit">
              {label}
            </span>
          ))}
          {result.matched.length === 0 && <span className="hint">无</span>}
        </div>
      </div>
    </div>
  );
}
