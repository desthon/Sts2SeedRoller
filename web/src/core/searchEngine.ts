/**
 * 搜索入口：把条件丢进 Worker 批量扫描，主线程只收进度和命中。
 *
 * UI 只需要 await searchSeeds(req, onProgress, signal)，不必关心 Worker 细节。
 */

import type { SearchRequest, SeedResult } from './search';
import type { ScanMessage, WorkerRequest } from '../workers/scan.worker';

/**
 * 数据根目录的绝对 URL。
 * 构建时 BASE_URL 是 './'，主线程相对 document 解析没问题；
 * 但 Worker 里的相对基准是 /assets/scan.worker-*.js，必须先把绝对地址算好传进去。
 */
function resolveDataBase(): string {
  const raw = import.meta.env.BASE_URL;
  try {
    return new URL(raw, document.baseURI).href;
  } catch {
    return raw;
  }
}

function toWorkerRequest(req: SearchRequest): WorkerRequest {
  return {
    baseUrl: resolveDataBase(),
    version: req.version,
    character: req.character,
    ascension: req.ascension,
    players: req.players,
    mode: req.mode,
    count: req.count,
    startSeed: req.startSeed,
    neow: req.neow,
    act2: req.act2,
    act3: req.act3,
    events: req.events,
    shopRelics: req.shopRelics,
  };
}

export function searchSeeds(
  req: SearchRequest,
  onProgress: (scanned: number) => void,
  signal: AbortSignal,
): Promise<SeedResult[]> {
  return new Promise<SeedResult[]>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/scan.worker.ts', import.meta.url), { type: 'module' });
    const results: SeedResult[] = [];
    let settled = false;

    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(results);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (event: MessageEvent<ScanMessage>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress(msg.scanned ?? 0);
        return;
      }
      if (msg.type === 'hit' && msg.hit) {
        results.push({
          seed: msg.hit.seed,
          act1: msg.hit.act1Options
            ? {
                options: msg.hit.act1Options,
                rewards: msg.hit.act1Rewards ?? [],
                matchedOptions: msg.hit.act1MatchedOptions ?? [],
              }
            : undefined,
          act2Ancient: msg.hit.act2Ancient,
          act2Options: msg.hit.act2Options,
          act3Ancient: msg.hit.act3Ancient,
          act3Options: msg.hit.act3Options,
          eventActs: msg.hit.eventActs,
          shopRelicIds: msg.hit.shopRelicIds,
          matched: msg.hit.matched,
        });
        return;
      }
      if (msg.type === 'done') {
        if (settled) return;
        settled = true;
        onProgress(msg.scanned ?? req.count);
        cleanup();
        resolve(results);
        return;
      }
      if (msg.type === 'error') {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(msg.message ?? '扫描失败'));
      }
    };

    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(event.message || 'Worker 启动失败'));
    };

    worker.postMessage(toWorkerRequest(req));
  });
}
