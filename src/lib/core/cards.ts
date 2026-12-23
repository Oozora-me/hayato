import type { Denom, Hands, Rank, Seat, Side, Suit } from './types';

export const SEATS: Seat[] = ['N', 'E', 'S', 'W'];
export const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
export const RANKS: Rank[] = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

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
  A: 'A', K: 'K', Q: 'Q', J: 'J', T: '10', 9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2',
};

export const RANK_VALUE: Record<Rank, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2,
};

export const HCP_VALUE: Record<Rank, number> = {
  A: 4, K: 3, Q: 2, J: 1, T: 0, 9: 0, 8: 0, 7: 0, 6: 0, 5: 0, 4: 0, 3: 0, 2: 0,
};

export function isSeat(value: unknown): value is Seat {
  return value === 'N' || value === 'E' || value === 'S' || value === 'W';
}

export function isSuit(value: unknown): value is Suit {
  return value === 'S' || value === 'H' || value === 'D' || value === 'C';
}

export function isDenom(value: unknown): value is Denom {
  return isSuit(value) || value === 'NT';
}

/** 下家（顺时针）：N -> E -> S -> W -> N */
export function nextSeat(seat: Seat, step = 1): Seat {
  return SEATS[(SEAT_INDEX[seat] + step + 4 * 1000) % 4]!;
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

export function seatAt(start: Seat, offset: number): Seat {
  return nextSeat(start, offset);
}

/** 从起始方位开始，第 index 个轮到谁 */
export function seatAtTurn(start: Seat, index: number): Seat {
  return nextSeat(start, index % 4);
}

export function emptyHands(): Hands {
  return {
    N: { S: [], H: [], D: [], C: [] },
    E: { S: [], H: [], D: [], C: [] },
    S: { S: [], H: [], D: [], C: [] },
    W: { S: [], H: [], D: [], C: [] },
  };
}

export function cloneHands(hands: Hands): Hands {
  return {
    N: { S: [...hands.N.S], H: [...hands.N.H], D: [...hands.N.D], C: [...hands.N.C] },
    E: { S: [...hands.E.S], H: [...hands.E.H], D: [...hands.E.D], C: [...hands.E.C] },
    S: { S: [...hands.S.S], H: [...hands.S.H], D: [...hands.S.D], C: [...hands.S.C] },
    W: { S: [...hands.W.S], H: [...hands.W.H], D: [...hands.W.D], C: [...hands.W.C] },
  };
}

/** 按 A..2 降序排列某花色的牌 */
export function sortSuitRanks(ranks: Rank[]): Rank[] {
  return [...ranks].sort((a, b) => RANK_VALUE[b] - RANK_VALUE[a]);
}

/** 构造一张牌的标准编码，如 'SA'、'HT' */
export function makeCard(suit: Suit, rank: Rank): string {
  return `${suit}${rank}`;
}

export function cardSuit(card: string): Suit {
  return card[0] as Suit;
}

export function cardRank(card: string): Rank {
  return card[1] as Rank;
}

export function cardLabel(card: string): string {
  return `${SUIT_SYMBOL[cardSuit(card)]}${RANK_LABEL[cardRank(card)]}`;
}

/** 52 张牌的标准列表（♠ 到 ♣、A 到 2） */
export function fullDeck(): string[] {
  const deck: string[] = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push(makeCard(suit, rank));
  return deck;
}

/** 某家手牌的所有牌张编码（花色 S H D C，各花色降序） */
export function handCards(hand: Record<Suit, Rank[]>): string[] {
  const out: string[] = [];
  for (const suit of SUITS) {
    for (const rank of sortSuitRanks(hand[suit])) out.push(makeCard(suit, rank));
  }
  return out;
}

export function dealCards(hands: Hands): string[] {
  const out: string[] = [];
  for (const seat of SEATS) out.push(...handCards(hands[seat]));
  return out;
}

export function countHcp(hand: Record<Suit, Rank[]>): number {
  let total = 0;
  for (const suit of SUITS) for (const rank of hand[suit]) total += HCP_VALUE[rank] ?? 0;
  return total;
}

/** 牌型分布，如 5-3-3-2（按长度降序） */
export function shapeOf(hand: Record<Suit, Rank[]>): string {
  return SUITS.map((s) => hand[s].length)
    .sort((a, b) => b - a)
    .join('-');
}

export function handCount(hand: Record<Suit, Rank[]>): number {
  return SUITS.reduce((sum, suit) => sum + hand[suit].length, 0);
}

/**
 * 解析一张牌的 token：接受 SA / S10 / ST / ♠A / 10S 等常见写法。
 * 返回标准编码（如 'ST'）；无法解析返回 null。
 */
export function parseCardToken(raw: string): string | null {
  const token = raw.trim().toUpperCase().replace(/♠/g, 'S').replace(/♥/g, 'H').replace(/♦/g, 'D').replace(/♣/g, 'C');
  let m = /^([SHDC])(10|[AKQJT2-9])$/.exec(token);
  if (!m) m = /^(10|[AKQJT2-9])([SHDC])$/.exec(token);
  if (!m) return null;
  const suit = (/^[SHDC]$/.test(m[1]!) ? m[1] : m[2]) as Suit;
  const rankRaw = /^[SHDC]$/.test(m[1]!) ? m[2]! : m[1]!;
  const rank = (rankRaw === '10' ? 'T' : rankRaw) as Rank;
  return makeCard(suit, rank);
}

export interface ParsedDeal {
  hands: Hands;
  startSeat: Seat;
  errors: string[];
}

const SEAT_PREFIX: Record<string, Seat> = {
  N: 'N', E: 'E', S: 'S', W: 'W', '1': 'N', '2': 'E', '3': 'S', '4': 'W',
};

/**
 * 解析 PBN Deal 字符串，如：
 *   "N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 ..."
 * 返回尽力而为的四手牌（非法牌张忽略）与错误列表。
 */
export function parseDeal(raw: string): ParsedDeal {
  const errors: string[] = [];
  const hands = emptyHands();
  const text = raw.trim();
  if (!text) {
    errors.push('Deal 字符串为空');
    return { hands, startSeat: 'N', errors };
  }

  let startSeat: Seat = 'N';
  let body = text;
  const colon = text.indexOf(':');
  if (colon >= 0) {
    const prefix = text.slice(0, colon).trim().toUpperCase();
    const seat = SEAT_PREFIX[prefix];
    if (!seat) {
      errors.push(`Deal 起始方位无法识别："${prefix}"`);
    } else {
      startSeat = seat;
    }
    body = text.slice(colon + 1).trim();
  }

  const parts = body.split(/\s+/).filter(Boolean);
  if (parts.length !== 4) {
    errors.push(`Deal 应有 4 手牌，实际为 ${parts.length} 手`);
  }

  const order = seatsFrom(startSeat);
  for (let i = 0; i < Math.min(4, parts.length); i += 1) {
    const seat = order[i]!;
    const suitParts = parts[i]!.split('.');
    if (suitParts.length !== 4) {
      errors.push(`${SEAT_NAME[seat]}家牌型应有 4 个花色段（用 . 分隔），实际为 ${suitParts.length} 段`);
    }
    for (let s = 0; s < Math.min(4, suitParts.length); s += 1) {
      const suit = SUITS[s]!;
      const seg = suitParts[s]!.trim();
      if (seg === '' || seg === '-') continue;
      // 支持 T 与 10 混写：把 10 折叠为 T
      const normalized = seg.toUpperCase().replace(/10/g, 'T');
      for (const ch of normalized) {
        if (!(RANKS as string[]).includes(ch)) {
          errors.push(`${SEAT_NAME[seat]}家 ${SUIT_SYMBOL[suit]} 出现非法牌张："${ch}"`);
          continue;
        }
        hands[seat][suit].push(ch as Rank);
      }
    }
  }

  for (const seat of SEATS) {
    for (const suit of SUITS) hands[seat][suit] = sortSuitRanks(hands[seat][suit]);
  }

  // 整副牌一致性校验
  const seen = new Map<string, Seat>();
  for (const seat of SEATS) {
    for (const suit of SUITS) {
      for (const rank of hands[seat][suit]) {
        const key = makeCard(suit, rank);
        if (seen.has(key)) errors.push(`牌张重复：${SUIT_SYMBOL[suit]}${RANK_LABEL[rank]}（${SEAT_NAME[seen.get(key)!]}家 与 ${SEAT_NAME[seat]}家）`);
        else seen.set(key, seat);
      }
    }
  }
  for (const seat of SEATS) {
    const count = handCount(hands[seat]);
    if (count !== 13) errors.push(`${SEAT_NAME[seat]}家应有 13 张牌，实际为 ${count} 张`);
  }
  if (seen.size !== 52 && errors.length === 0) {
    errors.push(`整副牌应有 52 张，实际为 ${seen.size} 张`);
  }

  return { hands, startSeat, errors };
}

/** 序列化四手牌为 PBN Deal 字符串（默认以 N 起手） */
export function dealToPbn(hands: Hands, startSeat: Seat = 'N'): string {
  const parts = seatsFrom(startSeat).map((seat) => {
    return SUITS.map((suit) => {
      const ranks = sortSuitRanks(hands[seat][suit]);
      return ranks.length === 0 ? '-' : ranks.join('');
    }).join('.');
  });
  return `${startSeat}:${parts.join(' ')}`;
}

/** 校验四手牌是否构成一副合法的 52 张牌；返回问题列表（空数组表示合法） */
export function validateDeal(hands: Hands): string[] {
  const issues: string[] = [];
  const seen = new Map<string, Seat>();
  for (const seat of SEATS) {
    const count = handCount(hands[seat]);
    if (count !== 13) issues.push(`${SEAT_NAME[seat]}家 ${count} 张（应为 13 张）`);
    for (const suit of SUITS) {
      const ranks = hands[seat][suit];
      if (new Set(ranks).size !== ranks.length) issues.push(`${SEAT_NAME[seat]}家 ${SUIT_SYMBOL[suit]} 有重复牌张`);
      for (const rank of ranks) {
        const key = makeCard(suit, rank);
        const prev = seen.get(key);
        if (prev) issues.push(`${SUIT_SYMBOL[suit]}${RANK_LABEL[rank]} 重复出现在${SEAT_NAME[prev]}家与${SEAT_NAME[seat]}家`);
        else seen.set(key, seat);
      }
    }
  }
  if (seen.size !== 52 && issues.length === 0) issues.push(`整副牌 ${seen.size} 张（应为 52 张）`);
  return issues;
}

export function isCompleteDeal(hands: Hands): boolean {
  return validateDeal(hands).length === 0;
}

/** 某家手牌中是否还有这张牌 */
export function handHasCard(hand: Record<Suit, Rank[]>, card: string): boolean {
  const suit = cardSuit(card);
  const rank = cardRank(card);
  return hand[suit]?.includes(rank) ?? false;
}

/** 从牌型中移除一张牌（返回值表示是否移除成功）；可直接修改传入对象 */
export function removeCardFromHand(hand: Record<Suit, Rank[]>, card: string): boolean {
  const suit = cardSuit(card);
  const rank = cardRank(card);
  const list = hand[suit];
  const idx = list.indexOf(rank);
  if (idx < 0) return false;
  list.splice(idx, 1);
  return true;
}

/** 向牌型添加一张牌并保持降序；重复牌张会被忽略并返回 false */
export function addCardToHand(hand: Record<Suit, Rank[]>, card: string): boolean {
  const suit = cardSuit(card);
  const rank = cardRank(card);
  const list = hand[suit];
  if (list.includes(rank)) return false;
  list.push(rank);
  hand[suit] = sortSuitRanks(list);
  return true;
}

/** 洗牌并发出四手牌（可注入随机源便于测试） */
export function randomDeal(rng: () => number = Math.random): Hands {
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  const hands = emptyHands();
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
