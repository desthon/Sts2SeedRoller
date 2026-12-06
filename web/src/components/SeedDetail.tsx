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
          <span className="act-block__value">接口未返回明细</span>
        </summary>
        <p className="hint">
          SeedResult 目前只包含第二、三幕的先古之民明细。需要展示涅奥遗物/卡牌/药水的命中结果时，
          在 src/core/search.ts 的 SeedResult 上补 act1 字段，本面板会随之显示。
        </p>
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
