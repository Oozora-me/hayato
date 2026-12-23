'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { dealerOf, vulnerabilityOf } from '@/lib/core/board';
import { validateDeal } from '@/lib/core/cards';
import { ddCacheKey, dealForDds } from '@/lib/core/dd';
import type { Board, DdResult } from '@/lib/core/types';
import { getDdCacheServerSnapshot, getDdCacheSnapshot, putCachedDd, subscribeDdCache } from './dd-cache';
import { solveDd, type DdJob } from './dd-client';

export interface BoardDdState {
  job: DdJob | null;
  result: DdResult | undefined;
  status: 'done' | 'solving' | 'idle' | 'error' | 'unavailable';
  error: string | null;
  solve: () => void;
}

/** 根据牌局生成双明手任务（牌型不完整时返回 null） */
export function buildDdJob(board: Board): DdJob | null {
  if (!board.hasDeal) return null;
  if (validateDeal(board.deal).length > 0) return null;
  const deal = dealForDds(board.deal);
  const dealer = dealerOf(board);
  const vul = vulnerabilityOf(board);
  return { key: ddCacheKey(deal, dealer, vul), deal, dealer, vul };
}

/** 订阅某副牌的双明手结果：命中缓存直接返回，否则（auto 时）自动提交 Worker 求解 */
export function useBoardDd(board: Board, options?: { auto?: boolean }): BoardDdState {
  const auto = options?.auto !== false;
  const snapshot = useSyncExternalStore(subscribeDdCache, getDdCacheSnapshot, getDdCacheServerSnapshot);
  const job = useMemo(() => buildDdJob(board), [board]);
  const [solving, setSolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const run = useCallback(async () => {
    const current = buildDdJob(board);
    if (!current) return;
    if (getDdCacheSnapshot().map[current.key]) return;
    const requestId = ++requestRef.current;
    setSolving(true);
    setError(null);
    try {
      const result = await solveDd(current);
      putCachedDd(current.key, result);
    } catch (err) {
      if (requestRef.current === requestId) setError(err instanceof Error ? err.message : '双明手求解失败');
    } finally {
      if (requestRef.current === requestId) setSolving(false);
    }
  }, [board]);

  useEffect(() => {
    requestRef.current += 1;
    setSolving(false);
    setError(null);
    if (!auto) return;
    const current = buildDdJob(board);
    if (!current) return;
    if (getDdCacheSnapshot().map[current.key]) return;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.key, auto]);

  const key = job?.key ?? null;
  const result = key ? snapshot.map[key] : undefined;
  let status: BoardDdState['status'];
  if (!job) status = 'unavailable';
  else if (result) status = 'done';
  else if (solving) status = 'solving';
  else if (error) status = 'error';
  else status = 'idle';

  return { job, result, status, error, solve: () => void run() };
}
