import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigPanel } from './components/ConfigPanel';
import { ResultsPanel, type RunStatus } from './components/ResultsPanel';
import {
  DEFAULT_RUN_CONFIG,
  EMPTY_FILTER,
  pruneFilter,
  toSearchRequest,
  type FilterState,
  type RunConfig,
} from './core/filter';
import { search, type SearchRequest, type SeedResult } from './core/search';
import { loadManifest } from './data/loader';
import { useVersionData } from './hooks/useVersionData';

const DEFAULT_VERSION = '0.114.0';
const FALLBACK_VERSIONS = ['0.114.0', '0.107.1', '0.106.1', '0.105.1', '0.103.2', '0.99.1'];

function sameFilter(a: FilterState, b: FilterState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export default function App() {
  const [versions, setVersions] = useState<string[]>(FALLBACK_VERSIONS);
  const [version, setVersion] = useState(DEFAULT_VERSION);
  const { data, loading, error } = useVersionData(version);

  const [config, setConfig] = useState<RunConfig>(DEFAULT_RUN_CONFIG);
  const [filter, setFilter] = useState<FilterState>(EMPTY_FILTER);

  const [status, setStatus] = useState<RunStatus>('idle');
  const [scanned, setScanned] = useState(0);
  const [results, setResults] = useState<SeedResult[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [selectedSeed, setSelectedSeed] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const requestRef = useRef<SearchRequest | null>(null);

  // 版本列表来自构建产物 data/manifest.json
  useEffect(() => {
    let cancelled = false;
    loadManifest()
      .then((entries) => {
        if (cancelled) return;
        const list = entries.map((entry) => entry.version);
        if (list.length === 0) return;
        setVersions(list);
        setVersion((current) => (list.includes(current) ? current : (list[0] as string)));
      })
      .catch(() => {
        // manifest 缺失时用内置列表兜底，不影响主流程
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 切换版本后裁掉新版本里不存在的条件（例如旧版没有 FISHING_ROD）
  useEffect(() => {
    if (!data) return;
    setFilter((prev) => {
      const next = pruneFilter(prev, data);
      return sameFilter(prev, next) ? prev : next;
    });
  }, [data]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    },
    [],
  );

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const handleVersionChange = useCallback(
    (next: string) => {
      abortRef.current?.abort();
      stopTimer();
      setVersion(next);
      setStatus('idle');
      setScanned(0);
      setResults([]);
      setElapsedMs(0);
      setRunError(null);
      setSelectedSeed(null);
    },
    [stopTimer],
  );

  const handleConfigChange = useCallback((patch: Partial<RunConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleFilterChange = useCallback((patch: Partial<FilterState>) => {
    setFilter((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStart = useCallback(async () => {
    const request = toSearchRequest(version, config, filter);
    requestRef.current = request;

    const controller = new AbortController();
    abortRef.current = controller;
    stopRequestedRef.current = false;

    setStatus('running');
    setScanned(0);
    setResults([]);
    setRunError(null);
    setSelectedSeed(null);
    setElapsedMs(0);
    startedAtRef.current = performance.now();
    stopTimer();
    timerRef.current = window.setInterval(() => {
      setElapsedMs(performance.now() - startedAtRef.current);
    }, 100);

    try {
      const found = await search(request, setScanned, controller.signal);
      setResults(found);
      // 引擎在 abort 时是 resolve 而不是 reject，所以用 stopRequested 区分"手动停止"与"正常跑完"
      setStatus(stopRequestedRef.current || controller.signal.aborted ? 'stopped' : 'done');
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        setStatus('stopped');
      } else {
        setStatus('error');
        setRunError(caught instanceof Error ? caught.message : String(caught));
      }
    } finally {
      stopTimer();
      setElapsedMs(performance.now() - startedAtRef.current);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [config, filter, stopTimer, version]);

  const handleStop = useCallback(() => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  }, []);

  const running = status === 'running';
  const versionLabel = useMemo(
    () => (data ? `${data.version} · ${data.acts.map((act) => act.nameZh).join(' / ')}` : version),
    [data, version],
  );

  return (
    <div className="app">
      <ConfigPanel
        versions={versions}
        version={version}
        onVersionChange={handleVersionChange}
        data={data}
        loading={loading}
        error={error}
        config={config}
        onConfigChange={handleConfigChange}
        filter={filter}
        onFilterChange={handleFilterChange}
        onStart={handleStart}
        running={running}
      />
      <div className="workspace">
        <div className="workspace__head">
          <span className="workspace__title">搜索结果</span>
          <span className="workspace__sub">{versionLabel}</span>
        </div>
        <ResultsPanel
          status={status}
          scanned={scanned}
          elapsedMs={elapsedMs}
          results={results}
          running={running}
          error={runError}
          onStop={handleStop}
          selectedSeed={selectedSeed}
          onSelect={setSelectedSeed}
          config={config}
          data={data}
        />
      </div>
    </div>
  );
}
