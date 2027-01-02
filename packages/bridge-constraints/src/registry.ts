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

function suitRanks(hand: HandView, suit: Suit): { len: number; a: boolean; k: boolean; q: boolean; j: boolean; t: boolean } {
  const h = topHonors(hand, suit);
  return { len: hand.length(suit), ...h, t: hand.has(`${suit}T` as Card) };
}

function suitsOf(args?: Args): Suit[] {
  return args?.suit ? [String(args.suit) as Suit] : SUIT_ORDER;
}

function countRedealLosers(hand: HandView, args?: Args): number {
  let total = 0;
  for (const suit of suitsOf(args)) {
    const { len, a, k, q, j, t } = suitRanks(hand, suit);
    let losers = 0;
    if (len >= 1 && !a) losers += 1;
    if (len >= 2 && !k) losers += 1;
    if (len >= 3 && (!q || (losers === 2 && !j && !t))) losers += !q ? 1 : 0.5;
    total += losers;
  }
  return total;
}

function countNewLtc(hand: HandView, args?: Args): number {
  let total = 0;
  for (const suit of suitsOf(args)) {
    const { len, a, k, q } = suitRanks(hand, suit);
    if (len >= 1 && !a) total += 1.5;
    if (len >= 2 && !k) total += 1;
    if (len >= 3 && !q) total += 0.5;
  }
  return total;
}

function countQp(hand: HandView, args?: Args): number {
  let n = 0;
  for (const suit of suitsOf(args)) {
    if (hand.has(`${suit}A` as Card)) n += 3;
    if (hand.has(`${suit}K` as Card)) n += 2;
    if (hand.has(`${suit}Q` as Card)) n += 1;
  }
  return n;
}

function countPt(hand: HandView, args?: Args): number {
  let total = 0;
  for (const suit of suitsOf(args)) {
    const { len, a, k, q, j, t } = suitRanks(hand, suit);
    const lenPt = Math.max(len - 3, 0);
    if (a && k && q) total += 3 + lenPt;
    else if ((a && k && j) || (a && q && j)) total += 2.5 + lenPt;
    else if ((a && k) || (a && q && t) || (k && q && j)) total += 2 + lenPt;
    else if ((a && q) || (k && j && t)) total += 1.5 + lenPt;
    else if ((a && j) || (k && q && len >= 3)) total += 1.5 + lenPt;
    else if (a || (k && q) || (k && j)) total += 1 + lenPt;
    else if (q && j && len >= 3) total += 1 + lenPt;
    else if ((k && len >= 2) || ((q || (j && t)) && len >= 3)) total += 0.5 + lenPt;
    else total += lenPt;
  }
  return total;
}

function countFreakness(hand: HandView): number {
  const lengths = SUIT_ORDER.map((suit) => hand.length(suit));
  const base = lengths.reduce((sum, len) => sum + Math.max(len - 4, 3 - len), 0);
  const shortest = Math.min(...lengths);
  return base + (shortest === 0 ? 2 : shortest === 1 ? 1 : 0);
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

function countAces(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) if (hand.has(`${suit}A` as Card)) n += 1;
  return n;
}

function countKeycards(hand: HandView, args?: Args): number {
  let n = countAces(hand);
  const trump = typeof args?.trump === 'string' ? args.trump.toUpperCase() : 'NT';
  if (trump !== 'NT' && SUIT_ORDER.includes(trump as Suit) && hand.has(`${trump}K` as Card)) n += 1;
  return n;
}

function countTop3(hand: HandView): number {
  let n = 0;
  for (const suit of SUIT_ORDER) {
    const h = topHonors(hand, suit);
    n += Number(h.a) + Number(h.k) + Number(h.q);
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
  { name: 'hcp', evaluate: (h, args) => args?.suit ? suitHcp(h, args) : h.hcp(), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} HCP` : 'HCP' },
  { name: 'controls', evaluate: (h, args) => args?.suit ? suitControls(h, args) : countControls(h), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} 控制数` : '控制数（A=2,K=1）' },
  { name: 'quickTricks', evaluate: (h) => countQuickTricks(h), describe: () => '快速赢墩' },
  { name: 'ltc', evaluate: (h) => countLtc(h), describe: () => '输张数（LTC）' },
  { name: 'losers', evaluate: (h, args) => countRedealLosers(h, args), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} Redeal 输张` : 'Redeal 输张（可含半输张）' },
  { name: 'newltc', evaluate: (h, args) => countNewLtc(h, args), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} 新输张` : '新输张（A 1.5，K 1，Q 0.5）' },
  { name: 'qp', evaluate: (h, args) => countQp(h, args), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} QP` : 'QP（A=3，K=2，Q=1）' },
  { name: 'pt', evaluate: (h, args) => countPt(h, args), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} 打牌赢墩` : '打牌赢墩' },
  { name: 'freakness', evaluate: (h) => countFreakness(h), describe: () => '畸形度' },
  { name: 'l1', evaluate: (h) => h.shapeSorted()[0], describe: () => '最长套张数' },
  { name: 'l2', evaluate: (h) => h.shapeSorted()[1], describe: () => '第二长套张数' },
  { name: 'l3', evaluate: (h) => h.shapeSorted()[2], describe: () => '第三长套张数' },
  { name: 'l4', evaluate: (h) => h.shapeSorted()[3], describe: () => '最短套张数' },
  { name: 'top3', evaluate: (h, args) => args?.suit ? suitTop3(h, args) : countTop3(h), describe: (args) => args?.suit ? `${SUIT_NAMES[String(args.suit) as Suit] ?? '花色'} 顶三张` : '顶三张数量（A、K、Q 各 1）' },
  { name: 'aces', evaluate: (h) => countAces(h), describe: () => 'A 数（关键张近似）' },
  {
    name: 'keycards',
    evaluate: (h, args) => countKeycards(h, args),
    describe: (args) => {
      const trump = typeof args?.trump === 'string' ? args.trump.toUpperCase() : 'NT';
      return trump === 'NT' ? '关键张（4 A）' : `关键张（4 A + 将牌 ${trump}K）`;
    },
  },
  { name: 'distPoints', evaluate: (h) => countDistPoints(h), describe: () => '牌型点（缺3单2双1）' },
  { name: 'lengthPoints', evaluate: (h) => countLengthPoints(h), describe: () => '长度点（超过4张每张+1）' },
  { name: 'ruleOf20', evaluate: (h) => h.hcp() + 2 * longest(h), describe: () => '20 法则（HCP+2×最长套）' },
  { name: 'ruleOf15', evaluate: (h) => h.hcp() + longest(h), describe: () => '15 法则（HCP+最长套）' },
  { name: 'ruleOf15s', evaluate: (h) => h.hcp() + h.length('S'), describe: () => '15 法则·第四家（HCP+♠ 张数）' },
  { name: 'ruleOf26', evaluate: (h) => h.hcp() + twoLongest(h), describe: () => '26 法则（HCP+两长套）' },
  { name: 'totalPoints', evaluate: (h) => h.hcp() + countDistPoints(h), describe: () => '总点（HCP+牌型点）' },
  { name: 'suitHcp', evaluate: (h, args) => suitHcp(h, args), describe: (args) => `${SUIT_NAMES[String(args?.suit ?? 'S') as Suit] ?? '花色'} HCP` },
  {
    name: 'stoppers',
    evaluate: (h, args) => {
      const suit = (args?.suit ?? 'S') as Suit;
      const len = h.length(suit);
      if (h.has(`${suit}A` as Card)) return 1;
      if (h.has(`${suit}K` as Card) && len >= 2) return 1;
      if (h.has(`${suit}Q` as Card) && len >= 3) return 1;
      return 0;
    },
    describe: (args) => `${SUIT_NAMES[String(args?.suit ?? 'S') as Suit] ?? '花色'} 挡张（A / Kx / Qxx）`,
  },
  {
    name: 'semiBalanced',
    evaluate: (h) => {
      const [a, b, c] = h.shapeSorted();
      return a <= 6 && c >= 2 && !(a === 6 && b === 5) ? 1 : 0;
    },
    describe: () => '半均型（≤6 张套、无双缺，6322/5422 等）',
  },
  {
    name: 'suitQuality',
    evaluate: (h) => {
      let best = 0;
      for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
        const len = h.length(suit);
        let q = Math.max(0, len - 4);
        if (h.has(`${suit}A` as Card)) q += 3;
        if (h.has(`${suit}K` as Card)) q += 2;
        if (h.has(`${suit}Q` as Card)) q += 1;
        if (h.has(`${suit}J` as Card)) q += 0.5;
        if (q > best) best = q;
      }
      return best;
    },
    describe: () => '最佳套质量（A3 K2 Q1 J0.5 + 超 4 张 +1）',
  },
  {
    name: 'custom',
    evaluate: (h, args) => customWeights(h, args),
    describe: (args) => `自定义权重 ${String(args?.weights ?? '4,3,2,1')}`,
  },
];

function suitTop3(hand: HandView, args?: Args): number {
  const suit = (args?.suit ?? 'S') as Suit;
  const h = topHonors(hand, suit);
  return Number(h.a) + Number(h.k) + Number(h.q);
}

function suitControls(hand: HandView, args?: Args): number {
  const suit = (args?.suit ?? 'S') as Suit;
  const h = topHonors(hand, suit);
  return (h.a ? 2 : 0) + (h.k ? 1 : 0);
}

function customWeights(hand: HandView, args?: Args): number {
  const raw = String(args?.weights ?? '4,3,2,1');
  const weights = raw.split(',').map((x) => Number(x.trim()));
  const ranks = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const;
  const suits = args?.suit ? [String(args.suit) as Suit] : SUIT_ORDER;
  let n = 0;
  for (const suit of suits) {
    for (let i = 0; i < ranks.length; i += 1) {
      if (hand.has(`${suit}${ranks[i]}` as Card)) n += weights[i] ?? 0;
    }
  }
  return n;
}

function suitHcp(hand: HandView, args?: Args): number {
  const suit = (args?.suit ?? 'S') as Suit;
  let n = 0;
  for (const rank of ['A', 'K', 'Q', 'J'] as const) {
    if (hand.has(`${suit}${rank}` as Card)) n += { A: 4, K: 3, Q: 2, J: 1 }[rank];
  }
  return n;
}
