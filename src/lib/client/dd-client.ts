import type { DdResult, Seat, Vulnerability } from '@/lib/core/types';
import { ddsVulnerability, seatIndex } from '@/lib/core/dd';
import type { NextCardsJob, NextCardsSolveResult } from '@/lib/core/next-cards';

export interface DdJob {
  key: string;
  deal: string;
  dealer: Seat;
  vul: Vulnerability;
}

interface Pending {
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface WorkerReply {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

let worker: Worker | null = null;
let sequence = 0;
const pending = new Map<number, Pending>();

function rejectAll(error: Error) {
  for (const entry of pending.values()) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.reject(error);
  }
  pending.clear();
}

function getWorker(): Worker {
  if (typeof window === 'undefined') throw new Error('双明手求解仅支持在浏览器中运行');
  if (!worker) {
    worker = new Worker(new URL('../../workers/dd.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const data = event.data;
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      if (entry.timer) clearTimeout(entry.timer);
      if (data.ok && data.result !== undefined) entry.resolve(data.result);
      else entry.reject(new Error(data.error ?? '双明手求解失败'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || '双明手求解线程异常');
      rejectAll(error);
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function post<T>(buildMessage: (id: number) => unknown, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let w: Worker;
    try {
      w = getWorker();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${label}超时`));
    }, timeoutMs);
    pending.set(id, { resolve: (result) => resolve(result as T), reject, timer });
    try {
      w.postMessage(buildMessage(id));
    } catch (error) {
      pending.delete(id);
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** 异步求解一副牌的双明手表；多个请求会排队依次交给 Worker */
export function solveDd(job: DdJob, timeoutMs = 30000): Promise<DdResult> {
  return post<DdResult>(
    (id) => ({
      id,
      kind: 'dd',
      deal: job.deal,
      dealer: seatIndex(job.dealer),
      vul: ddsVulnerability(job.vul),
    }),
    timeoutMs,
    '双明手求解',
  );
}

/** 求解某个出牌局面下，下一家每张合法候选牌的双明手得分 */
export function solveNextCards(job: NextCardsJob, timeoutMs = 20000): Promise<NextCardsSolveResult> {
  return post<NextCardsSolveResult>(
    (id) => ({
      id,
      kind: 'play',
      trump: job.trump,
      first: job.first,
      currentTrickSuit: job.currentTrickSuit,
      currentTrickRank: job.currentTrickRank,
      remainCards: job.remainCards,
    }),
    timeoutMs,
    '候选牌推演',
  );
}

/** 当前是否有求解任务在进行 */
export function ddBusy(): boolean {
  return pending.size > 0;
}
