'use client';

import { useMemo } from 'react';
import { resolveContract } from '@/lib/core/board';
import { outcomeFromScore, type PlayLinePosition } from '@/lib/core/play-line';
import type { Board } from '@/lib/core/types';
import { useNextCards, type NextCardsState } from './use-next-cards';

/** 一张合法牌的双明手结果 */
export interface CandidateResult {
  delta: number;
  /** 是否为当前局面的最优出牌（所有牌结果相同时全部为 false） */
  best: boolean;
  declarerTricks: number;
  target: number;
}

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
    const scoreByCard = new Map(cards.map((c) => [c.card, c.score]));
    let bestScore: number | null = null;
    for (const card of position.legal) {
      const score = scoreByCard.get(card);
      if (score !== undefined && (bestScore === null || score > bestScore)) bestScore = score;
    }
    const map = new Map<string, CandidateResult>();
    let anyNotBest = false;
    for (const card of position.legal) {
      const score = scoreByCard.get(card);
      if (score === undefined) continue;
      const outcome = outcomeFromScore(position, score, { level: contract.level, declarer });
      const best = bestScore !== null && score === bestScore;
      if (!best) anyNotBest = true;
      map.set(card, { ...outcome, best });
    }
    // 所有候选牌结果一样时不做「最优」标记，避免满手都是星标
    if (!anyNotBest) {
      for (const value of map.values()) value.best = false;
    }
    return map;
  }, [usable, position, cards, contract, declarer]);

  return { status, error, results };
}
