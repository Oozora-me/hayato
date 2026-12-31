import {
  SEATS, SUITS, RANKS, HCP_VALUE, RANK_VALUE,
  isSeat, isSuit, isDenom, nextSeat, partnerOf, sideOf, seatsFrom, seatAtTurn,
  sortSuitRanks, makeCard, cardSuit as coreCardSuit, cardRank as coreCardRank, cardLabel as coreCardLabel,
  fullDeck, handCards, dealCards, handCount,
  handHcp, shapeOf, parseCard, parseDealPbn, dealToPbn, validateDeal, isCompleteDeal,
  hasCard, emptyDeal, cloneDeal,
} from '@hayato/bridge-core';
import type { Card, Deal, Denom, Hand as CoreHand, Rank, Seat, Side, Suit, Vulnerability } from '@hayato/bridge-core';

// 展示文案与表现层常量（站点自有；纯领域类型/函数来自 @hayato/bridge-core）
export { SEATS, SUITS, RANKS, HCP_VALUE, RANK_VALUE, isSeat, isSuit, isDenom, nextSeat, partnerOf, sideOf, seatsFrom, seatAtTurn };
export { sortSuitRanks, makeCard, fullDeck, handCards, dealCards, handCount, shapeOf, dealToPbn, validateDeal, isCompleteDeal };

/** 站点旧签名：接受 string（核心为 Card 联合类型） */
export function cardSuit(card: string): Suit {
  return coreCardSuit(card as Card);
}
export function cardRank(card: string): Rank {
  return coreCardRank(card as Card);
}
export function cardLabel(card: string): string {
  return coreCardLabel(card as Card);
}

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: '黑桃', H: '红心', D: '方块', C: '梅花' };
export const SEAT_NAME: Record<Seat, string> = { N: '北', E: '东', S: '南', W: '西' };
export const SEAT_FULL_NAME: Record<Seat, string> = { N: '北家', E: '东家', S: '南家', W: '西家' };
export const SEAT_ENGLISH: Record<Seat, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
export const SIDE_NAME: Record<Side, string> = { NS: '南北', EW: '东西' };
export const SEAT_INDEX: Record<Seat, number> = { N: 0, E: 1, S: 2, W: 3 };
/** 花色颜色类别：用于 UI 上红色花色（♥♦）与黑色花色（♠♣）的区分 */
export const RED_SUITS = new Set<Suit>(['H', 'D']);
export const RANK_LABEL: Record<Rank, string> = {
  A: 'A', K: 'K', Q: 'Q', J: 'J', T: 'T', 9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2',
};

/** 站点旧类型名：Hands = Deal（迁移兼容别名） */
export type Hands = Deal;
/** 站点旧手牌类型名 */
export type Hand = CoreHand;

/** 从起始方位开始，第 index 个轮到谁 */
export function seatAt(start: Seat, offset: number): Seat {
  return nextSeat(start, offset);
}
export function emptyHands(): Hands {
  return emptyDeal();
}
export function cloneHands(hands: Hands): Hands {
  return cloneDeal(hands);
}
export function countHcp(hand: Record<Suit, Rank[]>): number {
  return handHcp(hand);
}
/** 宽松牌张解析（站点旧名，返回标准编码或 null） */
export function parseCardToken(raw: string): Card | null {
  return parseCard(raw);
}

export interface ParsedDeal {
  hands: Hands;
  startSeat: Seat;
  errors: string[];
}
/** 解析 PBN Deal 字符串（宽松：错误收集到 errors） */
export function parseDeal(raw: string): ParsedDeal {
  const parsed = parseDealPbn(raw);
  return { hands: parsed.deal, startSeat: parsed.startSeat, errors: parsed.errors };
}

export function handHasCard(hand: Record<Suit, Rank[]>, card: string): boolean {
  return hasCard(hand, card as Card);
}
/** 从牌型中移除一张牌（原地修改；返回是否成功） */
export function removeCardFromHand(hand: Record<Suit, Rank[]>, card: string): boolean {
  const suit = cardSuit(card as Card);
  const rank = cardRank(card as Card);
  const list = hand[suit];
  const idx = list.indexOf(rank);
  if (idx < 0) return false;
  list.splice(idx, 1);
  return true;
}
/** 向牌型添加一张牌并保持降序（原地修改；重复牌张返回 false） */
export function addCardToHand(hand: Record<Suit, Rank[]>, card: string): boolean {
  const c = card as Card;
  const suit = cardSuit(c);
  const rank = cardRank(c);
  const list = hand[suit];
  if (list.includes(rank)) return false;
  list.push(rank);
  hand[suit] = sortSuitRanks(list);
  return true;
}

/** 洗牌并发出四手牌（可注入随机函数） */
export function randomDeal(rng: () => number = Math.random): Hands {
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  const hands = emptyDeal();
  let k = 0;
  for (const seat of SEATS) {
    for (let n = 0; n < 13; n += 1) {
      const card = deck[k++]!;
      hands[seat][cardSuit(card)].push(cardRank(card));
    }
    for (const suit of SUITS) hands[seat][suit] = sortSuitRanks(hands[seat][suit]);
  }
  return hands;
}

/** 找出整副牌中未分配（或缺失）的牌张 */
export function missingCards(hands: Hands): string[] {
  const present = new Set(dealCards(hands));
  return fullDeck().filter((card) => !present.has(card));
}

/** 找出重复出现的牌张及其归属 */
export function duplicateCards(hands: Hands): { card: string; seats: Seat[] }[] {
  const owners = new Map<string, Seat[]>();
  for (const seat of SEATS) {
    for (const card of handCards(hands[seat])) {
      const list = owners.get(card) ?? [];
      if (!list.includes(seat)) list.push(seat);
      owners.set(card, list);
    }
  }
  return [...owners.entries()].filter(([, seats]) => seats.length > 1).map(([card, seats]) => ({ card, seats }));
}

export type { Card, Deal, Denom, Rank, Seat, Side, Suit, Vulnerability };
