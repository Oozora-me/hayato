import { validateDeal } from './cards';
import { resolveContract } from './board';
import { DD_STRAIN_INDEX } from './dd';
import { buildPlayLine, remainingToDds, type PlayLinePosition } from './play-line';
import type { Board, Denom, Rank, Seat, Suit } from './types';

/** 单张候选牌的双明手得分（出牌方在这张牌打出后还能赢得的墩数） */
export interface NextCardScore {
  card: string;
  score: number;
}

/** Worker 返回的候选牌求解结果 */
export interface NextCardsSolveResult {
  cards: NextCardScore[];
  ms: number;
}

/** 交给 Worker 的 SolveBoardPBN 请求（已按 DDS 枚举转换） */
export interface NextCardsJob {
  key: string;
  trump: number;
  first: number;
  currentTrickSuit: number[];
  currentTrickRank: number[];
  remainCards: string;
}

const DDS_SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const DDS_RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14,
};
const SEAT_INDEX: Record<Seat, number> = { N: 0, E: 1, S: 2, W: 3 };

/** 牌局是否具备候选牌推演条件（完整牌型 + 有效定约 + 还未出完） */
export function canSolveNextCards(board: Board, position: PlayLinePosition): boolean {
  if (!board.hasDeal || position.allPlayed || position.legal.length === 0) return false;
  const resolved = resolveContract(board);
  if (!resolved.contract || !resolved.declarer) return false;
  return validateDeal(board.deal).length === 0;
}

/**
 * 候选牌局面的缓存键：牌型 + 定约 + 当前出牌局面（剩余牌、已出墩数、当前墩、轮次、庄家已赢墩）
 * 任一项不同都会得到不同结果，因此可直接作为结果缓存的唯一键。
 */
export function nextCardsKey(board: Board, position: PlayLinePosition): string | null {
  if (!canSolveNextCards(board, position)) return null;
  const resolved = resolveContract(board);
  const c = resolved.contract!;
  const trick = position.trickCards.map((t) => t.card).join(',');
  return [
    'nc1',
    `${c.level}${c.denom}${c.doubled}`,
    resolved.declarer,
    position.toPlay,
    position.trickLeader,
    position.completedTricks,
    position.declarerTricksSoFar,
    position.remaining ? remainingToDds(position.remaining) : '',
    trick,
  ].join('|');
}

export function buildNextCardsJob(board: Board, position: PlayLinePosition): NextCardsJob | null {
  const key = nextCardsKey(board, position);
  if (!key) return null;
  const resolved = resolveContract(board);
  const c = resolved.contract!;
  const trump: Denom = c.denom;
  const suits = [0, 0, 0];
  const ranks = [0, 0, 0];
  position.trickCards.forEach((tc, j) => {
    suits[j] = DDS_SUIT_INDEX[tc.card[0] as Suit] ?? 0;
    ranks[j] = DDS_RANK_VALUE[tc.card[1] as Rank] ?? 0;
  });
  return {
    key,
    trump: DD_STRAIN_INDEX[trump],
    // DDS 的 first 必须是当前墩首攻者；未开墩时就是即将领出者
    first: SEAT_INDEX[position.trickLeader],
    currentTrickSuit: suits,
    currentTrickRank: ranks,
    remainCards: remainingToDds(position.remaining),
  };
}

/** 从牌局与出牌线直接生成求解任务（供编辑器 / 调试使用） */
export function nextCardsJobForLine(board: Board, line: string[]): NextCardsJob | null {
  const position = buildPlayLine(board, line);
  return buildNextCardsJob(board, position);
}
