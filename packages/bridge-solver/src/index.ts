import { dealToPbn, validateDeal, type Deal, type Denom, type Seat, type Vulnerability } from '@hayato/bridge-core';

export interface DdTable {
  tricks: Record<Denom, Record<Seat, number>>;
  par?: { nsScore: number; contracts: string[] };
}

export interface DdsSolver {
  ddTable(deal: Deal, dealer: Seat, vulnerability: Vulnerability): Promise<DdTable>;
  ddTableSync?(deal: Deal, dealer: Seat, vulnerability: Vulnerability): DdTable;
}

export type DdsErrorCode = 'SOLVER_UNAVAILABLE' | 'TIMEOUT' | 'INVALID_DEAL' | 'DDS_ERROR' | 'BAD_REPLY';
export class DdsError extends Error {
  code: DdsErrorCode;
  override cause?: unknown;
  constructor(code: DdsErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'DdsError';
    this.code = code;
    this.cause = cause;
  }
}

export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message' | 'error', listener: (event: unknown) => void): void;
  removeEventListener(type: 'message' | 'error', listener: (event: unknown) => void): void;
  terminate?(): void;
}

const DENOM_ORDER: Denom[] = ['S', 'H', 'D', 'C', 'NT'];
const SEAT_ORDER: Seat[] = ['N', 'E', 'S', 'W'];

export function toDdsDeal(deal: Deal): string {
  const issues = validateDeal(deal);
  if (issues.length > 0) throw new DdsError('INVALID_DEAL', `牌局不完整：${issues[0]}`);
  return dealToPbn(deal, 'N');
}
export function ddsDealerIndex(dealer: Seat): number {
  return SEAT_ORDER.indexOf(dealer);
}
export function ddsVulIndex(vulnerability: Vulnerability): number {
  switch (vulnerability) {
    case 'None': return 0;
    case 'All': return 1;
    case 'NS': return 2;
    case 'EW': return 3;
  }
}

/** 把 DDS 的 5×4 数组（[S,H,D,C,NT] × [N,E,S,W]）归一化为按花色/座位索引的表 */
export function fromDdsTable(raw: number[][], par?: { score: number; contracts: string[] }): DdTable {
  if (!Array.isArray(raw) || raw.length !== 5) throw new DdsError('BAD_REPLY', 'DDS 结果应为 5 行');
  const tricks = {} as Record<Denom, Record<Seat, number>>;
  for (let s = 0; s < 5; s += 1) {
    const row = raw[s];
    if (!Array.isArray(row) || row.length !== 4) throw new DdsError('BAD_REPLY', `DDS 结果第 ${s} 行应为 4 列`);
    const rec = {} as Record<Seat, number>;
    for (let p = 0; p < 4; p += 1) {
      const v = row[p];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 13) throw new DdsError('BAD_REPLY', `DDS 墩数非法：${String(v)}`);
      rec[SEAT_ORDER[p]!] = v;
    }
    tricks[DENOM_ORDER[s]!] = rec;
  }
  const out: DdTable = { tricks };
  if (par) out.par = { nsScore: par.score, contracts: [...par.contracts] };
  return out;
}

export function ddCacheKey(deal: Deal, dealer: Seat, vulnerability: Vulnerability): string {
  return `${toDdsDeal(deal)}|${dealer}|${vulnerability}`;
}

export interface DdCachePort {
  get(key: string): DdTable | undefined | Promise<DdTable | undefined>;
  set(key: string, table: DdTable): void | Promise<void>;
}

export function createCachedSolver(base: DdsSolver, cache: DdCachePort): DdsSolver {
  const inFlight = new Map<string, Promise<DdTable>>();
  return {
    async ddTable(deal, dealer, vulnerability): Promise<DdTable> {
      const key = ddCacheKey(deal, dealer, vulnerability);
      const hit = await cache.get(key);
      if (hit) return hit;
      const pending = inFlight.get(key);
      if (pending) return pending;
      const p = (async () => {
        const table = await base.ddTable(deal, dealer, vulnerability);
        try {
          await cache.set(key, table);
        } catch {
          // 缓存写失败不影响结果
        }
        return table;
      })();
      inFlight.set(key, p);
      try {
        return await p;
      } finally {
        inFlight.delete(key);
      }
    },
    ...(base.ddTableSync
      ? {
          ddTableSync(deal: Deal, dealer: Seat, vulnerability: Vulnerability): DdTable {
            const key = ddCacheKey(deal, dealer, vulnerability);
            const syncGet = cache.get(key);
            if (syncGet && !(syncGet instanceof Promise)) return syncGet;
            return base.ddTableSync!(deal, dealer, vulnerability);
          },
        }
      : {}),
  };
}

export interface WorkerSolverOptions {
  createWorker: () => WorkerLike;
  timeoutMs?: number;
}

interface WorkerReply { id?: number; ok?: boolean; result?: { table: number[][]; par?: { score: number; contracts: string[] } }; error?: string }

/** 浏览器 Worker 适配：与 hayato 现有 dd.worker.ts 协议一致（{id, kind:"dd", deal, dealer, vul}） */
export function createWorkerSolver(opts: WorkerSolverOptions): DdsSolver & { dispose(): void } {
  const timeoutMs = opts.timeoutMs ?? 30_000;
  let worker: WorkerLike | null = null;
  let seq = 0;
  const pending = new Map<number, { resolve: (t: DdTable) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  const rejectAll = (error: Error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  const ensureWorker = (): WorkerLike => {
    if (worker) return worker;
    try {
      worker = opts.createWorker();
    } catch (error) {
      throw new DdsError('SOLVER_UNAVAILABLE', '无法创建 DDS Worker', error);
    }
    worker.addEventListener('message', (event: unknown) => {
      const data = (event as { data?: WorkerReply }).data;
      if (!data || typeof data.id !== 'number') return;
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      clearTimeout(entry.timer);
      if (data.ok && data.result) {
        try {
          entry.resolve(fromDdsTable(data.result.table, data.result.par));
        } catch (error) {
          entry.reject(error instanceof Error ? error : new Error(String(error)));
        }
      } else {
        entry.reject(new DdsError('DDS_ERROR', data.error ?? '双明手求解失败'));
      }
    });
    worker.addEventListener('error', (event: unknown) => {
      const msg = (event as { message?: string })?.message;
      rejectAll(new DdsError('DDS_ERROR', msg || 'DDS Worker 线程异常'));
      worker?.terminate?.();
      worker = null;
    });
    return worker;
  };

  return {
    ddTable(deal, dealer, vulnerability): Promise<DdTable> {
      let dealPbn: string;
      try {
        dealPbn = toDdsDeal(deal);
      } catch (error) {
        return Promise.reject(error);
      }
      return new Promise<DdTable>((resolve, reject) => {
        let w: WorkerLike;
        try {
          w = ensureWorker();
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        const id = ++seq;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new DdsError('TIMEOUT', '双明手求解超时'));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try {
          w.postMessage({ id, kind: 'dd', deal: dealPbn, dealer: ddsDealerIndex(dealer), vul: ddsVulIndex(vulnerability) });
        } catch (error) {
          pending.delete(id);
          clearTimeout(timer);
          reject(new DdsError('DDS_ERROR', '发送求解请求失败', error));
        }
      });
    },
    dispose() {
      rejectAll(new DdsError('SOLVER_UNAVAILABLE', '求解器已释放'));
      worker?.terminate?.();
      worker = null;
    },
  };
}

interface DdsModule {
  CalcDDTablePBN(input: { cards: string }): { resTable: number[][] };
  DealerPar(tableResult: unknown, dealer: number, vul: number): { score: number; contracts: readonly string[] };
}

export interface NodeSolverOptions {
  timeoutMs?: number;
  /** 测试注入：返回 { loadDds, Dds }（默认动态导入 bridge-dds） */
  loader?: () => Promise<{ loadDds: () => Promise<unknown>; Dds: new (mod: unknown) => DdsModule }>;
}

/** Node / bench 适配：直接加载 bridge-dds WASM（不进入浏览器 bundle） */
export async function createNodeSolver(opts?: NodeSolverOptions): Promise<DdsSolver> {
  let loader = opts?.loader;
  if (!loader) {
    loader = async () => {
      const mod = (await import('bridge-dds')) as { loadDds: () => Promise<unknown>; Dds: new (m: unknown) => DdsModule };
      return { loadDds: mod.loadDds, Dds: mod.Dds };
    };
  }
  let dds: DdsModule;
  try {
    const { loadDds, Dds } = await loader();
    dds = new Dds(await loadDds());
  } catch (error) {
    throw new DdsError('SOLVER_UNAVAILABLE', '加载 bridge-dds 失败', error);
  }
  const run = (deal: Deal, dealer: Seat, vulnerability: Vulnerability): DdTable => {
    const dealPbn = toDdsDeal(deal);
    const tableResult = dds.CalcDDTablePBN({ cards: dealPbn });
    const par = dds.DealerPar(tableResult, ddsDealerIndex(dealer), ddsVulIndex(vulnerability));
    return fromDdsTable(tableResult.resTable, { score: par.score, contracts: [...par.contracts] });
  };
  return {
    async ddTable(deal, dealer, vulnerability) {
      return run(deal, dealer, vulnerability);
    },
    ddTableSync(deal, dealer, vulnerability) {
      return run(deal, dealer, vulnerability);
    },
  };
}
