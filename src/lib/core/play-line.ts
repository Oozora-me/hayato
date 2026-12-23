import {
  SEATS,
  SUITS,
  cardSuit,
  cloneHands,
  handCards,
  nextSeat,
  sortSuitRanks,
  seatAtTurn,
} from './cards';
import { resolveContract, trickWinnerIndex } from './board';
import { resolvePlayRecord, type PlayConvention, type ResolvedPlay, type ResolvedPlayStep, type ResolvedPlayTrick } from './play-record';
import type { Board, Denom, Hands, Rank, Seat, Side, Suit } from './types';

/** 一行出牌记录中的一个位置 */
export interface PlayLineCard {
  index: number;
  seat: Seat;
  card: string;
}

/** 某一时刻（已出 n 张）的完整出牌局面 */
export interface PlayLinePosition {
  /** 有效的前缀（遇到非法牌/占位即截断） */
  cards: string[];
  count: number;
  /** 已完成的整墩数 */
  completedTricks: number;
  /** 庄家方在已完成墩中已赢的墩数 */
  declarerTricksSoFar: number;
  /** 当前（或最后）一墩的编号，1 起；0 张时为 1 */
  trickNo: number;
  /** 当前（或下一）墩的首攻方位 */
  trickLeader: Seat;
  /** 当前墩已出的牌；刚好 4 张（整墩完成）时为空 */
  trickCards: PlayLineCard[];
  /** 下一张该谁出 */
  toPlay: Seat;
  /** 四家剩余手牌 */
  remaining: Hands;
  /** 下一家可出的合法牌（按花色 ♠♥♦♣、点数从大到小） */
  legal: string[];
  /** 52 张已全部出完 */
  allPlayed: boolean;
}

/**
 * 按「赢家领出下一墩」的规则，为每条出牌记录计算实际出牌方位。
 * 不能用 seatAtTurn(playStart, i) 线性推算：下一墩由上一墩赢家领出。
 */
export function playSeats(cards: (string | null)[], playStart: Seat, trump: Denom | null): (Seat | null)[] {
  const seats: (Seat | null)[] = new Array(cards.length).fill(null);
  let leader = playStart;
  for (let start = 0; start < cards.length; start += 4) {
    const slice = cards.slice(start, start + 4);
    for (let j = 0; j < slice.length; j += 1) {
      seats[start + j] = nextSeat(leader, j);
    }
    if (slice.length === 4 && slice.every((c) => c !== null)) {
      const winIdx = trickWinnerIndex(slice, trump);
      if (winIdx === null) break;
      leader = nextSeat(leader, winIdx);
    } else {
      break;
    }
  }
  return seats;
}

/** 一手牌转 PBN 花色串（♠♥♦♣，各花色由大到小） */
export function handToPbn(hand: Record<Suit, Rank[]>): string {
  return SUITS.map((s) => sortSuitRanks(hand[s]).join('')).join('.');
}

/** 四家剩余牌 → DDS 的 remainCards 字符串（N 起手、空格分隔四家） */
export function remainingToDds(remaining: Hands): string {
  return SEATS.map((seat) => `${seat}:${handToPbn(remaining[seat])}`).join(' ');
}

/** 合法出牌：有领出花色必须跟花，否则可出任意牌 */
export function legalCardsFor(remaining: Hands, toPlay: Seat, trickCards: { card: string }[]): string[] {
  const hand = remaining[toPlay];
  if (trickCards.length > 0) {
    const led = cardSuit(trickCards[0]!.card);
    if (hand[led].length > 0) return sortSuitRanks(hand[led]).map((r) => `${led}${r}`);
  }
  return handCards(hand);
}

/** 解析出牌线（实际记录 + 推演）到指定张数；非法牌会自动截断 */
export function buildPlayLine(board: Board, line: string[]): PlayLinePosition {
  const resolved = resolveContract(board);
  const trump: Denom | null = resolved.contract?.denom ?? null;
  const declarer = resolved.declarer;
  const declarerSide: Side | null = declarer ? (declarer === 'N' || declarer === 'S' ? 'NS' : 'EW') : null;

  const remaining = cloneHands(board.deal);
  const cards: string[] = [];
  const seats: Seat[] = [];
  let leader = board.playStart;
  let trickLeader = board.playStart;
  let completedTricks = 0;
  let declarerTricksSoFar = 0;
  let trickStart = 0;

  for (let i = 0; i < line.length; i += 1) {
    if (cards.length >= 52) break;
    const raw = line[i];
    if (!raw || raw.length < 2) break;
    const suit = raw[0] as Suit;
    const rank = raw[1] as Rank;
    if (!SUITS.includes(suit)) break;
    const offset = i % 4;
    const seat = nextSeat(leader, offset);
    const hand = remaining[seat];
    const idx = hand[suit].indexOf(rank);
    if (idx < 0) break;
    if (offset > 0) {
      const ledSuit = cardSuit(cards[trickStart]!);
      if (suit !== ledSuit && hand[ledSuit].length > 0) break;
    }

    hand[suit].splice(idx, 1);
    cards.push(raw);
    seats.push(seat);

    if (offset === 0) trickLeader = seat;
    if (offset === 3) {
      const trickCards = cards.slice(trickStart, trickStart + 4);
      const winIdx = trickWinnerIndex(trickCards, trump);
      if (winIdx !== null) {
        const winner = nextSeat(leader, winIdx);
        if (declarerSide && (winner === 'N' || winner === 'S' ? 'NS' : 'EW') === declarerSide) {
          declarerTricksSoFar += 1;
        }
        leader = winner;
        trickLeader = winner;
      }
      completedTricks += 1;
      trickStart = cards.length;
    }
  }

  const count = cards.length;
  const partial = count % 4;
  const trickCards: PlayLineCard[] =
    partial > 0
      ? Array.from({ length: partial }, (_, j) => ({
          index: count - partial + j,
          seat: seats[count - partial + j]!,
          card: cards[count - partial + j]!,
        }))
      : [];

  const currentTrickLeader = trickLeader;
  const toPlay = count >= 52 ? nextSeat(leader, 1) : partial > 0 ? nextSeat(trickLeader, partial) : leader;
  const legal = count >= 52 ? [] : legalCardsFor(remaining, toPlay, trickCards);

  return {
    cards,
    count,
    completedTricks,
    declarerTricksSoFar,
    trickNo: count === 0 ? 1 : Math.floor((count - 1) / 4) + 1,
    trickLeader: currentTrickLeader,
    trickCards,
    toPlay,
    remaining,
    legal,
    allPlayed: count >= 52,
  };
}

export interface NextCardOutcome {
  /** 庄家方最终可赢墩数（含已完成墩） */
  declarerTricks: number;
  /** 相对定约目标（level + 6）的差值：正数超墩，0 刚好，负数宕 */
  delta: number;
  target: number;
}

/** 把 DDS SolveBoard 返回的「出牌方剩余可赢墩数」换算为定约结果 */
export function outcomeFromScore(
  position: PlayLinePosition,
  score: number,
  contract: { level: number; declarer: Seat },
): NextCardOutcome {
  const moverIsNS = position.toPlay === 'N' || position.toPlay === 'S';
  const declarerIsNS = contract.declarer === 'N' || contract.declarer === 'S';
  const remainingTricks = 13 - position.completedTricks;
  const futureDeclarer = moverIsNS === declarerIsNS ? score : remainingTricks - score;
  const declarerTricks = position.declarerTricksSoFar + futureDeclarer;
  const target = contract.level + 6;
  return { declarerTricks, delta: declarerTricks - target, target };
}

/** 格式化定约差值：+1 / = / -2 */
export function formatDelta(delta: number): string {
  if (delta === 0) return '=';
  return delta > 0 ? `+${delta}` : `${delta}`;
}

export { seatAtTurn };

/**
 * 解析牌局的出牌记录（board.play）为按出牌先后顺序排列的实际出牌，
 * 自动兼容固定方位列（带 `-` 占位）与按出牌顺序两种写法。
 */
export function resolvePlay(board: Board): ResolvedPlay {
  const resolved = resolveContract(board);
  return resolvePlayRecord(board, resolved.contract?.denom ?? null);
}

export type { PlayConvention, ResolvedPlay, ResolvedPlayStep, ResolvedPlayTrick };
