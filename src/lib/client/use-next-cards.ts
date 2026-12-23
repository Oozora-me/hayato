'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { NextCardScore, NextCardsJob } from '@/lib/core/next-cards';
import { buildNextCardsJob } from '@/lib/core/next-cards';
import type { PlayLinePosition } from '@/lib/core/play-line';
import type { Board } from '@/lib/core/types';
import { solveNextCards } from './dd-client';

/** 进程内缓存：同一局面（同一 key）只求解一次 */
const cache = new Map<string, NextCardScore[]>();
const inflight = new Map<string, Promise<NextCardScore[]>>();
const MAX_CACHE = 900;

function remember(key: string, cards: NextCardScore[]) {
  cache.set(key, cards);
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

export interface NextCardsState {
  key: string | null;
  /** 出牌方每张牌的双明手得分（含 equals 展开）；已按牌型去重 */
  cards: NextCardScore[] | undefined;
  status: 'done' | 'solving' | 'idle' | 'error' | 'unavailable';
  error: string | null;
}

function requestCards(job: NextCardsJob): Promise<NextCardScore[]> {
  const running = inflight.get(job.key);
  if (running) return running;
  const promise = solveNextCards(job)
    .then((result) => {
      remember(job.key, result.cards);
      return result.cards;
    })
    .finally(() => {
      inflight.delete(job.key);
    });
  inflight.set(job.key, promise);
  return promise;
}

/**
 * 订阅当前出牌局面的候选牌求解结果：
 * 局面一变（key 变化）就向 Worker 提交新的 SolveBoardPBN；命中缓存时同步返回。
 */
export function useNextCards(board: Board, position: PlayLinePosition | null): NextCardsState {
  const job = useMemo<NextCardsJob | null>(() => (position ? buildNextCardsJob(board, position) : null), [board, position]);
  const key = job?.key ?? null;
  const [settled, setSettled] = useState<{ key: string | null; cards?: NextCardScore[]; error: string | null }>({
    key: null,
    error: null,
  });
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!job || !key) return;
    if (cache.has(key)) return;
    let active = true;
    requestCards(job)
      .then((cards) => {
        if (active && aliveRef.current) setSettled({ key, cards, error: null });
      })
      .catch((err: unknown) => {
        if (active && aliveRef.current) {
          setSettled({ key, cards: undefined, error: err instanceof Error ? err.message : '候选牌推演失败' });
        }
      });
    return () => {
      active = false;
    };
  }, [job, key]);

  const cached = key ? cache.get(key) : undefined;
  const cards = cached ?? (settled.key === key ? settled.cards : undefined);
  const error = settled.key === key && !cards ? settled.error : null;

  let status: NextCardsState['status'];
  if (!key || !job) status = 'unavailable';
  else if (cards) status = 'done';
  else if (error) status = 'error';
  else if (position && position.legal.length > 0) status = 'solving';
  else status = 'idle';

  return { key, cards, status, error };
}
