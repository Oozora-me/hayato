import type { Card, HandView } from './hand-view';
import type { Suit } from '@hayato/bridge-core';

export type Args = Record<string, number | string>;

export interface EvaluatorDef {
  name: string;
  unit?: number;
  evaluate(hand: HandView, args?: Args): number;
  describe(args?: Args): string;
  soft?: (hand: HandView, targets: { min?: number; max?: number }, args?: Args) => number;
}

export interface EvaluatorRegistry {
  get(name: string): EvaluatorDef | undefined;
  register(def: EvaluatorDef): void;
  names(): string[];
}

export function createRegistry(extra: EvaluatorDef[] = []): EvaluatorRegistry {
  const map = new Map<string, EvaluatorDef>();
  for (const def of [...BUILTIN_EVALUATORS, ...extra]) map.set(def.name, def);
  return {
    get: (name) => map.get(name),
    register: (def) => {
      map.set(def.name, def);
    },
    names: () => [...map.keys()],
  };
}

const SUIT_NAMES: Record<Suit, string> = { S: '黑桃', H: '红心', D: '方块', C: '梅花' };
const SUIT_ORDER: Suit[] = ['S', 'H', 'D', 'C'];

function topHonors(hand: HandView, suit: Suit): { a: boolean; k: boolean; q: boolean; j: boolean } {
  return {
    a: hand.has(`${suit}A` as Card),
    k: hand.has(`${suit}K` as Card),
    q: hand.has(`${suit}Q` as Card),
    j: hand.has(`${suit}J` as Card),
  };
}

function countControls(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) {
    const h = topHonors(hand, suit);
    if (h.a) n += 2;
    if (h.k) n += 1;
  }
  return n;
}

function countQuickTricks(hand: HandView): number {
  let total = 0;
  for (const suit of SUIT_ORDER) {
    const h = topHonors(hand, suit);
    const len = hand.length(suit);
    if (len === 0) continue;
    if (h.a && h.k) total += 2;
    else if (h.a && h.q) total += 1.5;
    else if (h.a) total += 1;
    else if (h.k && h.q) total += 1;
    else if (h.k && len >= 2) total += 0.5;
  }
  return total;
}

function countLtc(hand: HandView): number {
  let losers = 0;
  for (const suit of SUIT_ORDER) {
    const len = hand.length(suit);
    if (len === 0) continue;
    const h = topHonors(hand, suit);
    if (len === 1) {
      if (!h.a) losers += 1;
    } else if (len === 2) {
      let missing = 0;
      if (!h.a) missing += 1;
      if (!h.k && !h.q) missing += 1;
      losers += Math.min(2, missing);
    } else {
      let missing = 0;
      if (!h.a) missing += 1;
      if (!h.k) missing += 1;
      if (!h.q) missing += 1;
      losers += missing;
    }
  }
  return losers;
}

function countTop3(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) {
    const h = topHonors(hand, suit);
    if (h.a) n += 3;
    if (h.k) n += 2;
    if (h.q) n += 1;
  }
  return n;
}

function countDistPoints(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) {
    const len = hand.length(suit);
    if (len === 0) n += 3;
    else if (len === 1) n += 2;
    else if (len === 2) n += 1;
  }
  return n;
}

function countLengthPoints(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) n += Math.max(0, hand.length(suit) - 4);
  return n;
}

function longest(hand: HandView): number {
  return Math.max(...SUIT_ORDER.map((s) => hand.length(s)));
}

function twoLongest(hand: HandView): number {
  return SUIT_ORDER.map((s) => hand.length(s))
    .sort((a, b) => b - a)
    .slice(0, 2)
    .reduce((a, b) => a + b, 0);
}

export const BUILTIN_EVALUATORS: EvaluatorDef[] = [
  { name: 'hcp', evaluate: (h) => h.hcp(), describe: () => 'HCP' },
  { name: 'controls', evaluate: (h) => countControls(h), describe: () => '控制数（A=2,K=1）' },
  { name: 'quickTricks', evaluate: (h) => countQuickTricks(h), describe: () => '快速赢墩' },
  { name: 'ltc', evaluate: (h) => countLtc(h), describe: () => '输张数（LTC）' },
  { name: 'top3', evaluate: (h) => countTop3(h), describe: () => '顶三张点（A3 K2 Q1）' },
  { name: 'distPoints', evaluate: (h) => countDistPoints(h), describe: () => '牌型点（缺3单2双1）' },
  { name: 'lengthPoints', evaluate: (h) => countLengthPoints(h), describe: () => '长度点（超过4张每张+1）' },
  { name: 'ruleOf20', evaluate: (h) => h.hcp() + 2 * longest(h), describe: () => '20 法则（HCP+2×最长套）' },
  { name: 'ruleOf15', evaluate: (h) => h.hcp() + longest(h), describe: () => '15 法则（HCP+最长套）' },
  { name: 'ruleOf26', evaluate: (h) => h.hcp() + twoLongest(h), describe: () => '26 法则（HCP+两长套）' },
  { name: 'totalPoints', evaluate: (h) => h.hcp() + countDistPoints(h), describe: () => '总点（HCP+牌型点）' },
  { name: 'suitHcp', evaluate: (h, args) => suitHcp(h, args), describe: (args) => `${SUIT_NAMES[String(args?.suit ?? 'S') as Suit] ?? '花色'} HCP` },
];

function suitHcp(hand: HandView, args?: Args): number {
  const suit = (args?.suit ?? 'S') as Suit;
  let n = 0;
  for (const rank of ['A', 'K', 'Q', 'J'] as const) {
    if (hand.has(`${suit}${rank}` as Card)) n += { A: 4, K: 3, Q: 2, J: 1 }[rank];
  }
  return n;
}
