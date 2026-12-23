import { SEAT_INDEX, cardRank, cardSuit, nextSeat } from './cards';
import type { Board, Denom, Seat, Suit } from './types';

/**
 * 出牌记录（board.play）的两种常见写法：
 * - columns：PBN 固定方位列（如 LoveBridge / USBC 导出），每墩 4 个位置固定按 playStart 起的
 *   N/E/S/W 列排列，未出的位置用 `-`（null）占位；例如 `[Play "E"]` 下第 3 列永远是 W 的牌。
 * - order：按实际出牌顺序排列，每个 token 依次是首攻者、下家……（部分记录会省略结尾占位）。
 */
export type PlayConvention = 'columns' | 'order';

export interface ResolvedPlayStep {
  seat: Seat;
  card: string;
  /** 在 board.play 中的下标 */
  tokenIndex: number;
  /** 第几墩（0 起） */
  trickIndex: number;
  /** 原始 PlayCard（用于保留注解/后缀） */
  token: Board['play'][number];
}

export interface ResolvedPlayTrick {
  leader: Seat;
  /** 按实际出牌顺序（首攻者起顺时针）排列的已出牌 */
  steps: ResolvedPlayStep[];
  winner: Seat | null;
  complete: boolean;
}

export interface ResolvedPlay {
  convention: PlayConvention;
  /** 已实际打出的牌（按出牌先后顺序，不含占位符） */
  cards: string[];
  steps: ResolvedPlayStep[];
  tricks: ResolvedPlayTrick[];
}

/** 判断一墩中哪张牌赢（trump 为 null 或 'NT' 表示无将）；cards 按出牌顺序排列 */
export function trickWinnerIndex(cards: (string | null)[], trump: Denom | null): number | null {
  const played = cards.map((c, i) => ({ c, i })).filter((x): x is { c: string; i: number } => x.c !== null);
  if (played.length === 0) return null;
  const ledSuit = cardSuit(played[0]!.c);
  const isTrump = (card: string) => trump !== null && trump !== 'NT' && cardSuit(card) === (trump as Suit);
  let best = played[0]!;
  for (const item of played.slice(1)) {
    const bTrump = isTrump(best.c);
    const iTrump = isTrump(item.c);
    if (iTrump && !bTrump) {
      best = item;
    } else if (iTrump && bTrump) {
      if (rankVal(item.c) > rankVal(best.c)) best = item;
    } else if (!iTrump && !bTrump && cardSuit(item.c) === ledSuit && cardSuit(best.c) === ledSuit) {
      if (rankVal(item.c) > rankVal(best.c)) best = item;
    }
  }
  return best.i;
}

function rankVal(card: string): number {
  const order = 'AKQJT98765432';
  return 14 - order.indexOf(cardRank(card));
}

interface ParseAttempt {
  convention: PlayConvention;
  steps: ResolvedPlayStep[];
  tricks: ResolvedPlayTrick[];
  /** 所有非空 token 都合法解析（没有在中间截断） */
  complete: boolean;
}

function parsePlay(board: Board, convention: PlayConvention, trump: Denom | null): ParseAttempt {
  const tokens = board.play;
  const remaining = {
    N: { S: [...board.deal.N.S], H: [...board.deal.N.H], D: [...board.deal.N.D], C: [...board.deal.N.C] },
    E: { S: [...board.deal.E.S], H: [...board.deal.E.H], D: [...board.deal.E.D], C: [...board.deal.E.C] },
    S: { S: [...board.deal.S.S], H: [...board.deal.S.H], D: [...board.deal.S.D], C: [...board.deal.S.C] },
    W: { S: [...board.deal.W.S], H: [...board.deal.W.H], D: [...board.deal.W.D], C: [...board.deal.W.C] },
  };
  const hasDeal = board.hasDeal;
  const startIdx = SEAT_INDEX[board.playStart];
  const steps: ResolvedPlayStep[] = [];
  const tricks: ResolvedPlayTrick[] = [];
  let leader: Seat = board.playStart;
  let complete = true;
  const trickCount = Math.ceil(tokens.length / 4);

  for (let t = 0; t < trickCount; t += 1) {
    const trickSteps: ResolvedPlayStep[] = [];
    for (let j = 0; j < 4; j += 1) {
      const seat = nextSeat(leader, j);
      let tokenIndex: number;
      if (convention === 'columns') {
        const col = (SEAT_INDEX[seat] - startIdx + 4) % 4;
        tokenIndex = t * 4 + col;
      } else {
        tokenIndex = t * 4 + j;
      }
      const token = tokens[tokenIndex];
      const card = token?.card ?? null;
      if (!card) break;
      if (hasDeal) {
        const hand = remaining[seat];
        if (!hand[cardSuit(card)]?.includes(cardRank(card))) {
          complete = false;
          break;
        }
        if (j > 0) {
          const led = cardSuit(trickSteps[0]!.card);
          if (cardSuit(card) !== led && hand[led].length > 0) {
            complete = false;
            break;
          }
        }
        remaining[seat][cardSuit(card)] = hand[cardSuit(card)].filter((r) => r !== cardRank(card));
      }
      trickSteps.push({ seat, card, tokenIndex, trickIndex: t, token });
    }

    if (complete) {
      // 本墩所有非空 token 都必须已经按出牌顺序纳入（防止列错位/抄录错误被静默吞掉）
      for (let k = 0; k < 4; k += 1) {
        const idx = t * 4 + k;
        if (idx >= tokens.length) break;
        if (tokens[idx]?.card && !trickSteps.some((s) => s.tokenIndex === idx)) {
          complete = false;
          break;
        }
      }
    }

    if (trickSteps.length === 0) {
      // 全是占位符的墩（或已经到结尾）：忽略并停止
      if (complete) complete = tokens.slice(t * 4, t * 4 + 4).every((p) => !p.card);
      break;
    }

    steps.push(...trickSteps);
    if (trickSteps.length === 4) {
      const winIdx = trickWinnerIndex(trickSteps.map((s) => s.card), trump);
      const winner = winIdx === null ? null : trickSteps[winIdx]!.seat;
      tricks.push({ leader, steps: trickSteps, winner, complete: Boolean(winner) });
      if (!winner) {
        complete = false;
        break;
      }
      leader = winner;
    } else {
      tricks.push({ leader, steps: trickSteps, winner: null, complete: false });
      break;
    }
    if (!complete) break;
  }

  if (complete) {
    const used = new Set(steps.map((s) => s.tokenIndex));
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i]?.card && !used.has(i)) {
        complete = false;
        break;
      }
    }
  }

  return { convention, steps, tricks, complete };
}

/**
 * 解析 board.play 为按出牌顺序排列的实际出牌。
 * 自动识别「固定方位列」与「实际顺序」两种记录习惯，取能合法解析更长的那个。
 */
export function resolvePlayRecord(board: Board, trump: Denom | null): ResolvedPlay {
  if (board.play.length === 0) {
    return { convention: 'order', cards: [], steps: [], tricks: [] };
  }
  const hasPlaceholder = board.play.some((p) => p.card === null);
  let chosen: ParseAttempt;
  if (!board.hasDeal) {
    chosen = parsePlay(board, hasPlaceholder ? 'columns' : 'order', trump);
  } else {
    const columns = parsePlay(board, 'columns', trump);
    const order = parsePlay(board, 'order', trump);
    const rank = (a: ParseAttempt) => (a.complete ? 1_000_000 : 0) + a.steps.length;
    chosen = rank(columns) >= rank(order) ? columns : order;
    // 都没能完整解析时，固定列只有在明显更长（或带占位符且不短）时才采用，否则按顺序处理
    if (!columns.complete && !order.complete && hasPlaceholder && columns.steps.length <= order.steps.length) {
      chosen = order;
    }
  }
  return {
    convention: chosen.convention,
    cards: chosen.steps.map((s) => s.card),
    steps: chosen.steps,
    tricks: chosen.tricks,
  };
}
