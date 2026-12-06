import { useEffect, useState } from 'react';
import { loadVersionData, type VersionData } from '../data/loader';

interface VersionDataState {
  data: VersionData | null;
  loading: boolean;
  error: string | null;
}

/** 按版本加载数据，切换版本时保留上一份数据直到新数据就绪，避免面板闪空 */
export function useVersionData(version: string): VersionDataState {
  const [state, setState] = useState<VersionDataState>({
    data: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: null }));

    loadVersionData(version)
      .then((data) => {
        if (cancelled) return;
        setState({ data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ data: null, loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [version]);

  return state;
}
