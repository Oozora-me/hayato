'use client';

import { useMemo } from 'react';
import { resolveContract } from '@/lib/core/board';
import { deriveCandidateResults, type CandidateResult } from '@/lib/core/candidates';
import type { PlayLinePosition } from '@/lib/core/play-line';
import type { Board } from '@/lib/core/types';
import { useNextCards, type NextCardsState } from './use-next-cards';

export type { CandidateResult };

export interface CandidateResultsState {
  status: NextCardsState['status'];
  error: string | null;
  /** card -> 结果；求解完成前为 null */
  results: Map<string, CandidateResult> | null;
}

/**
 * 分析模式：求当前轮到出牌者的每张合法牌的双明手结果，
 * 供牌桌上的手牌直接标注（+n / = / −n）。
 */
export function useCandidateResults(board: Board, position: PlayLinePosition | null, enabled = true): CandidateResultsState {
  const resolved = resolveContract(board);
  const contract = resolved.contract;
  const declarer = resolved.declarer;
  const usable = enabled && Boolean(position && !position.allPlayed && contract && declarer && position.legal.length > 0);
  const { cards, status, error } = useNextCards(board, usable ? position : null);

  const results = useMemo(() => {
    if (!usable || !position || !cards || !contract || !declarer) return null;
    return deriveCandidateResults(position, cards, { level: contract.level, declarer });
  }, [usable, position, cards, contract, declarer]);

  return { status, error, results };
}
