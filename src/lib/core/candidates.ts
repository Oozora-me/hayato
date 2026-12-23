import type { NextCardScore } from './next-cards';
import { outcomeFromScore, type PlayLinePosition } from './play-line';
import type { Seat } from './types';

/** 一张合法牌的双明手结果 */
export interface CandidateResult {
  delta: number;
  /** 是否为当前局面的最优出牌（所有牌结果相同时全部为 false） */
  best: boolean;
  declarerTricks: number;
  target: number;
}

/**
 * 分析模式：把「每张候选牌的 DDS 得分」换算成庄家方结果与最优标记，
 * 供牌桌上的手牌直接标注（+n / = / −n）。
 */
export function deriveCandidateResults(
  position: PlayLinePosition,
  cards: NextCardScore[],
  contract: { level: number; declarer: Seat },
): Map<string, CandidateResult> {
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
    const outcome = outcomeFromScore(position, score, contract);
    const best = bestScore !== null && score === bestScore;
    if (!best) anyNotBest = true;
    map.set(card, { ...outcome, best });
  }
  // 所有候选牌结果一样时不做「最优」标记，避免满手都是星标
  if (!anyNotBest) {
    for (const value of map.values()) value.best = false;
  }
  return map;
}
