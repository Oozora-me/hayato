import type { Card, Deal, Denom, Hand, Rank, Seat, Side, Suit, Rng } from './types';
import { shuffle } from './rng';

export const SEATS: readonly Seat[] = ['N', 'E', 'S', 'W'];
export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const DENOMS: readonly Denom[] = ['C', 'D', 'H', 'S', 'NT'];
export const RANKS: readonly Rank[] = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

export const HCP_VALUE: Record<Rank, number> = {
  A: 4, K: 3, Q: 2, J: 1, T: 0, '9': 0, '8': 0, '7': 0, '6': 0, '5': 0, '4': 0, '3': 0, '2': 0,
};
export const RANK_VALUE: Record<Rank, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
};

export class ParseError extends Error {
  code: 'BAD_CARD' | 'BAD_HAND' | 'BAD_DEAL';
  detail?: string;
  constructor(code: ParseError['code'], message: string, detail?: string) {
    super(message);
    this.name = 'ParseError';
    this.code = code;
    this.detail = detail;
  }
}

export function isSeat(value: unknown): value is Seat {
  return value === 'N' || value === 'E' || value === 'S' || value === 'W';
}
export function isSuit(value: unknown): value is Suit {
  return value === 'S' || value === 'H' || value === 'D' || value === 'C';
}
export function isDenom(value: unknown): value is Denom {
  return isSuit(value) || value === 'NT';
}

export function nextSeat(seat: Seat, step = 1): Seat {
  const idx = SEATS.indexOf(seat);
  return SEATS[(((idx + step) % 4) + 4) % 4]!;
}
export function partnerOf(seat: Seat): Seat {
  return nextSeat(seat, 2);
}
export function sideOf(seat: Seat): Side {
  return seat === 'N' || seat === 'S' ? 'NS' : 'EW';
}
export function seatsFrom(start: Seat): Seat[] {
  return [0, 1, 2, 3].map((i) => nextSeat(start, i));
}
export function seatAtTurn(start: Seat, index: number): Seat {
  return nextSeat(start, index);
}

export function sortSuitRanks(ranks: readonly Rank[]): Rank[] {
  return [...ranks].sort((a, b) => RANK_VALUE[b] - RANK_VALUE[a]);
}

export function makeCard(suit: Suit, rank: Rank): Card {
  return `${suit}${rank}`;
}
export function cardSuit(card: Card): Suit {
  return card[0] as Suit;
}
export function cardRank(card: Card): Rank {
  return card[1] as Rank;
}
export function cardLabel(card: Card): string {
  const symbol: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
  return `${symbol[cardSuit(card)]}${cardRank(card)}`;
}

/** 宽松解析一张牌（接受 SA / S10 / ST / ♠A / 10S）；非法返回 null */
export function parseCard(raw: string): Card | null {
  const token = raw.trim().toUpperCase().replace(/♠/g, 'S').replace(/♥/g, 'H').replace(/♦/g, 'D').replace(/♣/g, 'C');
  let m = /^([SHDC])(10|[AKQJT2-9])$/.exec(token);
  if (!m) m = /^(10|[AKQJT2-9])([SHDC])$/.exec(token);
  if (!m) return null;
  const suit = (/^[SHDC]$/.test(m[1]!) ? m[1] : m[2]) as Suit;
  const rankRaw = /^[SHDC]$/.test(m[1]!) ? m[2]! : m[1]!;
  const rank = (rankRaw === '10' ? 'T' : rankRaw) as Rank;
  return makeCard(suit, rank);
}

export function emptyHand(): Hand {
  return { S: [], H: [], D: [], C: [] };
}
export function emptyDeal(): Deal {
  return { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
}
export function cloneDeal(deal: Deal): Deal {
  return {
    N: { S: [...deal.N.S], H: [...deal.N.H], D: [...deal.N.D], C: [...deal.N.C] },
    E: { S: [...deal.E.S], H: [...deal.E.H], D: [...deal.E.D], C: [...deal.E.C] },
    S: { S: [...deal.S.S], H: [...deal.S.H], D: [...deal.S.D], C: [...deal.S.C] },
    W: { S: [...deal.W.S], H: [...deal.W.H], D: [...deal.W.D], C: [...deal.W.C] },
  };
}
export function fullDeck(): Card[] {
  const out: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) out.push(makeCard(suit, rank));
  return out;
}

export function lenOf(hand: Hand, suit: Suit): number {
  return hand[suit].length;
}
export function suitLengths(hand: Hand): [number, number, number, number] {
  return [hand.S.length, hand.H.length, hand.D.length, hand.C.length];
}
/** 降序牌型展示串，如 "5-3-3-2" */
export function shapeOf(hand: Hand): string {
  return suitLengths(hand)
    .slice()
    .sort((a, b) => b - a)
    .join('-');
}
export function handHcp(hand: Hand): number {
  let total = 0;
  for (const suit of SUITS) for (const rank of hand[suit]) total += HCP_VALUE[rank];
  return total;
}
export function handCount(hand: Hand): number {
  return SUITS.reduce((sum, suit) => sum + hand[suit].length, 0);
}
export function handCards(hand: Hand): Card[] {
  const out: Card[] = [];
  for (const suit of SUITS) for (const rank of sortSuitRanks(hand[suit])) out.push(makeCard(suit, rank));
  return out;
}
export function dealCards(deal: Deal): Card[] {
  const out: Card[] = [];
  for (const seat of SEATS) out.push(...handCards(deal[seat]));
  return out;
}

export function hasCard(hand: Hand, card: Card): boolean {
  return hand[cardSuit(card)].includes(cardRank(card));
}
export function normalizeHand(hand: Hand): Hand {
  const out = emptyHand();
  for (const suit of SUITS) out[suit] = sortSuitRanks([...new Set(hand[suit])]);
  return out;
}
/** 返回新对象；重复牌返回 null */
export function addCard(hand: Hand, card: Card): Hand | null {
  if (hasCard(hand, card)) return null;
  const next: Hand = { S: [...hand.S], H: [...hand.H], D: [...hand.D], C: [...hand.C] };
  next[cardSuit(card)] = sortSuitRanks([...next[cardSuit(card)], cardRank(card)]);
  return next;
}
/** 返回新对象；不存在返回 null */
export function removeCard(hand: Hand, card: Card): Hand | null {
  if (!hasCard(hand, card)) return null;
  const next: Hand = { S: [...hand.S], H: [...hand.H], D: [...hand.D], C: [...hand.C] };
  next[cardSuit(card)] = next[cardSuit(card)].filter((r) => r !== cardRank(card));
  return next;
}

const SEAT_NAME: Record<Seat, string> = { N: '北', E: '东', S: '南', W: '西' };

export function validateDeal(deal: Deal): string[] {
  const issues: string[] = [];
  const seen = new Map<Card, Seat>();
  for (const seat of SEATS) {
    const count = handCount(deal[seat]);
    if (count !== 13) issues.push(`${SEAT_NAME[seat]}家 ${count} 张（应为 13 张）`);
    for (const suit of SUITS) {
      const ranks = deal[seat][suit];
      if (new Set(ranks).size !== ranks.length) issues.push(`${SEAT_NAME[seat]}家 ${suit} 有重复牌张`);
      for (const rank of ranks) {
        const key = makeCard(suit, rank);
        const prev = seen.get(key);
        if (prev) issues.push(`${key} 重复出现在${SEAT_NAME[prev]}家与${SEAT_NAME[seat]}家`);
        else seen.set(key, seat);
      }
    }
  }
  if (seen.size !== 52 && issues.length === 0) issues.push(`整副牌 ${seen.size} 张（应为 52 张）`);
  return issues;
}
export function isCompleteDeal(deal: Deal): boolean {
  return validateDeal(deal).length === 0;
}

/** 用给定随机源发一副完整的牌（Fisher–Yates，north 起手 13 张依次发） */
export function randomDeal(rng: Rng): Deal {
  const deck = shuffle(rng, fullDeck());
  const deal = emptyDeal();
  let k = 0;
  for (const seat of SEATS) {
    for (let n = 0; n < 13; n += 1) {
      const card = deck[k++]!;
      deal[seat][cardSuit(card)].push(cardRank(card));
    }
    for (const suit of SUITS) deal[seat][suit] = sortSuitRanks(deal[seat][suit]);
  }
  return deal;
}

/** 严格解析单手牌文本："AJ.T98.Q42.KQJ5"（"." 或 "-" 表示空花色） */
export function parseHand(text: string): Hand {
  const parts = text.trim().split('.');
  if (parts.length !== 4) throw new ParseError('BAD_HAND', `手牌应有 4 个花色段，实际 ${parts.length} 段`);
  const hand = emptyHand();
  for (let s = 0; s < 4; s += 1) {
    const suit = SUITS[s]!;
    const seg = parts[s]!.trim().toUpperCase().replace(/10/g, 'T');
    if (seg === '' || seg === '-') continue;
    for (const ch of seg) {
      if (!(RANKS as readonly string[]).includes(ch)) throw new ParseError('BAD_HAND', `非法牌张：${ch}`, `${suit}:${seg}`);
      const rank = ch as Rank;
      if (hand[suit].includes(rank)) throw new ParseError('BAD_HAND', `重复牌张：${suit}${rank}`);
      hand[suit].push(rank);
    }
    hand[suit] = sortSuitRanks(hand[suit]);
  }
  if (handCount(hand) > 13) throw new ParseError('BAD_HAND', '手牌超过 13 张');
  return hand;
}

export function formatHand(hand: Hand): string {
  return SUITS.map((suit) => {
    const ranks = sortSuitRanks(hand[suit]);
    return ranks.length === 0 ? '-' : ranks.join('');
  }).join('.');
}

export interface ParsedDealPbn {
  deal: Deal;
  startSeat: Seat;
  errors: string[];
}
const SEAT_PREFIX: Record<string, Seat> = { N: 'N', E: 'E', S: 'S', W: 'W', '1': 'N', '2': 'E', '3': 'S', '4': 'W' };

/** 宽松解析 PBN Deal 串（错误收集到 errors） */
export function parseDealPbn(text: string): ParsedDealPbn {
  const errors: string[] = [];
  const deal = emptyDeal();
  const raw = text.trim();
  if (!raw) {
    errors.push('Deal 字符串为空');
    return { deal, startSeat: 'N', errors };
  }
  let startSeat: Seat = 'N';
  let body = raw;
  const colon = raw.indexOf(':');
  if (colon >= 0) {
    const prefix = raw.slice(0, colon).trim().toUpperCase();
    const seat = SEAT_PREFIX[prefix];
    if (!seat) errors.push(`Deal 起始方位无法识别："${prefix}"`);
    else startSeat = seat;
    body = raw.slice(colon + 1).trim();
  }
  const parts = body.split(/\s+/).filter(Boolean);
  if (parts.length !== 4) errors.push(`Deal 应有 4 手牌，实际为 ${parts.length} 手`);
  const order = seatsFrom(startSeat);
  for (let i = 0; i < Math.min(4, parts.length); i += 1) {
    const seat = order[i]!;
    const suitParts = parts[i]!.split('.');
    if (suitParts.length !== 4) errors.push(`${SEAT_NAME[seat]}家牌型应有 4 个花色段，实际为 ${suitParts.length} 段`);
    for (let s = 0; s < Math.min(4, suitParts.length); s += 1) {
      const suit = SUITS[s]!;
      const seg = suitParts[s]!.trim();
      if (seg === '' || seg === '-') continue;
      const normalized = seg.toUpperCase().replace(/10/g, 'T');
      for (const ch of normalized) {
        if (!(RANKS as readonly string[]).includes(ch)) {
          errors.push(`${SEAT_NAME[seat]}家 ${suit} 出现非法牌张："${ch}"`);
          continue;
        }
        deal[seat][suit].push(ch as Rank);
      }
    }
  }
  for (const seat of SEATS) for (const suit of SUITS) deal[seat][suit] = sortSuitRanks(deal[seat][suit]);
  const seen = new Map<string, Seat>();
  for (const seat of SEATS) {
    for (const suit of SUITS) {
      for (const rank of deal[seat][suit]) {
        const key = makeCard(suit, rank);
        if (seen.has(key)) errors.push(`牌张重复：${key}（${SEAT_NAME[seen.get(key)!]}家 与 ${SEAT_NAME[seat]}家）`);
        else seen.set(key, seat);
      }
    }
  }
  for (const seat of SEATS) {
    const count = handCount(deal[seat]);
    if (count !== 13) errors.push(`${SEAT_NAME[seat]}家应有 13 张牌，实际为 ${count} 张`);
  }
  if (seen.size !== 52 && errors.length === 0) errors.push(`整副牌应有 52 张，实际为 ${seen.size} 张`);
  return { deal, startSeat, errors };
}

export function dealToPbn(deal: Deal, startSeat: Seat = 'N'): string {
  const parts = seatsFrom(startSeat).map((seat) =>
    SUITS.map((suit) => {
      const ranks = sortSuitRanks(deal[seat][suit]);
      return ranks.length === 0 ? '-' : ranks.join('');
    }).join('.'),
  );
  return `${startSeat}:${parts.join(' ')}`;
}
