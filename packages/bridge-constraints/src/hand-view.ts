import type { Card, Hand, Rng, Suit } from '@hayato/bridge-core';
import { cardRank, cardSuit, handHcp, RANKS } from '@hayato/bridge-core';

export type { Card, Hand, Rng, Suit };

/** 求值视图：手牌的只读摘要，供约束求值使用（L02 §3） */
export interface HandView {
  readonly seat: Suit | null | string;
  length(suit: Suit): number;
  has(card: Card): boolean;
  hcp(): number;
  lengths(): [number, number, number, number];
  shapeSorted(): [number, number, number, number];
  cardCount(): number;
}

export function handView(hand: Hand, seat: string | null = null): HandView {
  const S = hand.S.length;
  const H = hand.H.length;
  const D = hand.D.length;
  const C = hand.C.length;
  let hcpValue: number | null = null;
  const counts: Record<Suit, number> = { S, H, D, C };
  return {
    seat,
    length: (suit: Suit) => counts[suit],
    has: (card: Card) => {
      const s = cardSuit(card);
      return hand[s].includes(cardRank(card));
    },
    hcp: () => {
      if (hcpValue === null) hcpValue = handHcp(hand);
      return hcpValue;
    },
    lengths: () => [S, H, D, C],
    shapeSorted: () => [S, H, D, C].sort((a, b) => b - a) as [number, number, number, number],
    cardCount: () => S + H + D + C,
  };
}

export function handViewFromCards(cards: readonly Card[], seat: string | null = null): HandView {
  const suitMap: Record<Suit, string[]> = { S: [], H: [], D: [], C: [] };
  for (const card of cards) suitMap[cardSuit(card)].push(cardRank(card));
  const hand = {
    S: suitMap.S as Hand['S'],
    H: suitMap.H as Hand['H'],
    D: suitMap.D as Hand['D'],
    C: suitMap.C as Hand['C'],
  };
  return handView(hand, seat);
}

export function fullDealDeck(): Card[] {
  const out: Card[] = [];
  for (const s of ['S', 'H', 'D', 'C'] as const) for (const r of RANKS) out.push(`${s}${r}` as Card);
  return out;
}
