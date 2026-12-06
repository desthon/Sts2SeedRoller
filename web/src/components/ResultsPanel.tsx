import type { SeedResult } from '../core/search';
import type { RunConfig } from '../core/filter';
import type { VersionData } from '../data/loader';
import { getAncientName, getCharacterName } from '../data/ancients';
import { SeedDetail } from './SeedDetail';

export type RunStatus = 'idle' | 'running' | 'done' | 'stopped' | 'error';

interface ResultsPanelProps {
  status: RunStatus;
  scanned: number;
  elapsedMs: number;
  results: SeedResult[];
  running: boolean;
  error: string | null;
  onStop: () => void;
  selectedSeed: string | null;
  onSelect: (seed: string | null) => void;
  config: RunConfig;
  data: VersionData | null;
}

const STATUS_TEXT: Record<RunStatus, string> = {
  idle: '待机',
  running: '扫描中',
  done: '已完成',
  stopped: '已停止',
  error: '出错',
};

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatNumber(value: number): string {
  return value.toLocaleString('zh-CN');
}

const MAX_VISIBLE_TAGS = 3;

export function ResultsPanel({
  status,
  scanned,
  elapsedMs,
  results,
  running,
  error,
  onStop,
  selectedSeed,
  onSelect,
  config,
  data,
}: ResultsPanelProps) {
  const selected = results.find((item) => item.seed === selectedSeed) ?? null;

  return (
    <main className="results-panel">
      <div className="status-bar">
        <span className={`status-pill status-pill--${status}`}>{STATUS_TEXT[status]}</span>
        <div className="status-metric">
          <span className="status-metric__label">已扫描</span>
          <span className="status-metric__value">{formatNumber(scanned)}</span>
        </div>
        <div className="status-metric">
          <span className="status-metric__label">命中</span>
          <span className="status-metric__value status-metric__value--hit">
            {formatNumber(results.length)}
          </span>
        </div>
        <div className="status-metric">
          <span className="status-metric__label">耗时</span>
          <span className="status-metric__value">{formatElapsed(elapsedMs)}</span>
        </div>
        {running && (
          <div className="progress" aria-hidden="true">
            <div className="progress__bar" />
          </div>
        )}
        <div className="status-bar__spacer" />
        <button type="button" className="btn btn--danger btn--sm" onClick={onStop} disabled={!running}>
          停止
        </button>
      </div>

      {error && <div className="banner banner--error">搜索失败：{error}</div>}

      <div className="table-wrap">
        <table className="result-table">
          <colgroup>
            <col style={{ width: '20%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '16%' }} />
            <col style={{ width: '16%' }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>种子</th>
              <th>角色</th>
              <th>第二幕先古之民</th>
              <th>第三幕先古之民</th>
              <th>命中条件</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row) => (
              <tr
                key={row.seed}
                className={row.seed === selectedSeed ? 'is-selected' : ''}
                onClick={() => onSelect(row.seed === selectedSeed ? null : row.seed)}
              >
                <td>
                  <code className="seed-text">{row.seed}</code>
                </td>
                <td className="cell-muted">{getCharacterName(config.character)}</td>
                <td>{row.act2Ancient ? getAncientName(row.act2Ancient) : '—'}</td>
                <td>{row.act3Ancient ? getAncientName(row.act3Ancient) : '—'}</td>
                <td>
                  <div className="tags">
                    {row.matched.slice(0, MAX_VISIBLE_TAGS).map((label) => (
                      <span key={label} className="tag tag--hit">
                        {label}
                      </span>
                    ))}
                    {row.matched.length > MAX_VISIBLE_TAGS && (
                      <span className="tag tag--more">
                        +{row.matched.length - MAX_VISIBLE_TAGS}
                      </span>
                    )}
                    {row.matched.length === 0 && <span className="cell-muted">—</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {results.length === 0 && (
          <div className="empty-state">
            {status === 'running'
              ? '正在扫描候选种子…'
              : '暂无结果。左侧选择条件后点击「开始搜索」。'}
          </div>
        )}
      </div>

      <footer className="results-foot">
        <span>数据版本 {data?.version ?? '—'}</span>
        <span>点击结果行查看种子详情</span>
      </footer>

      {selected && (
        <>
          <div className="drawer-backdrop" onClick={() => onSelect(null)} />
          <div className="drawer">
            <SeedDetail
              result={selected}
              config={config}
              data={data}
              onClose={() => onSelect(null)}
            />
          </div>
        </>
      )}
    </main>
  );
}
