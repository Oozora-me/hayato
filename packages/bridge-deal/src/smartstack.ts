import {
  HCP_VALUE, SUITS, cardRank, cardSuit, emptyDeal, fullDeck, shuffle,
  type Card, type Deal, type Rank, type Rng, type Seat, type Suit,
} from '@hayato/bridge-core';
import { Shape } from '@hayato/bridge-constraints';

export interface SmartStackSpec {
  seat: Seat;
  shape: string;
  evaluator?: 'hcp' | 'controls' | 'top3' | readonly number[];
  min?: number;
  max?: number;
}

// Unlike a predicate, SmartStack needs the full enumerated shape set.
const compiledShapes = new Map<string, Shape>();
export function stackShape(pattern: string): Shape {
  const hit = compiledShapes.get(pattern);
  if (hit) return hit;
  const shape = Shape.from(pattern);
  if (compiledShapes.size >= 32) compiledShapes.delete(compiledShapes.keys().next().value!);
  compiledShapes.set(pattern, shape);
  return shape;
}

function holdingValue(ranks: readonly Rank[], evaluator: SmartStackSpec['evaluator']): number {
  if (!evaluator || evaluator === 'hcp') return ranks.reduce((sum, rank) => sum + HCP_VALUE[rank], 0);
  const weights = evaluator === 'controls' ? [2, 1] : evaluator === 'top3' ? [1, 1, 1] : evaluator;
  return ranks.reduce((sum, rank) => sum + (weights[rankOrder(rank)] ?? 0), 0);
}

function combinations<T>(items: T[], k: number): T[][] {
  if (k < 0 || k > items.length) return [];
  if (k === 0) return [[]];
  const out: T[][] = [];
  const walk = (start: number, acc: T[]) => {
    if (acc.length === k) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i <= items.length - (k - acc.length); i += 1) {
      acc.push(items[i]!);
      walk(i + 1, acc);
      acc.pop();
    }
  };
  walk(0, []);
  return out;
}

function rankOrder(rank: string): number {
  return 'AKQJT98765432'.indexOf(rank);
}

/**
 * Redeal SmartStack：按 shape + 可加分值区间预计算权重，再直接抽出一手牌。
 * 已固定给该座位的牌必须保留；已固定给其他座位的牌不可用。
 */
export function prepareSmartStack(
  spec: SmartStackSpec,
  fixed: Partial<Record<Card, Seat>>,
): { total: number; sample: (rng: Rng) => Deal['N'] } {
  const shape = stackShape(spec.shape);
  const min = spec.min ?? 0;
  const max = spec.max ?? Infinity;
  const required: Record<Suit, Rank[]> = { S: [], H: [], D: [], C: [] };
  const available: Record<Suit, Rank[]> = { S: [], H: [], D: [], C: [] };
  for (const card of fullDeck()) {
    const owner = fixed[card];
    const suit = cardSuit(card);
    const rank = cardRank(card);
    if (owner === spec.seat) required[suit].push(rank);
    else if (owner === undefined) available[suit].push(rank);
  }

  const holdings: Array<Map<number, Map<number, Rank[][]>>> = SUITS.map(() => new Map());
  for (let si = 0; si < 4; si += 1) {
    const suit = SUITS[si]!;
    const must = required[suit];
    const pool = available[suit];
    const minLen = Math.max(shape.minLs[si]!, must.length);
    const maxLen = Math.min(shape.maxLs[si]!, must.length + pool.length);
    for (let len = minLen; len <= maxLen; len += 1) {
      const need = len - must.length;
      const buckets = new Map<number, Rank[][]>();
      holdings[si]!.set(len, buckets);
      for (const extra of combinations(pool, need)) {
        const ranks = [...must, ...extra];
        const value = holdingValue(ranks, spec.evaluator);
        const list = buckets.get(value) ?? [];
        list.push(ranks);
        buckets.set(value, list);
      }
    }
  }

  // The weight of each prefix is the number of valid completions, not the
  // number of distinct suit scores. All counts fit exactly in a JS integer.
  const memo = new Map<string, number>();
  const count = (lengths: number[], si: number, score: number): number => {
    if (score > max) return 0;
    if (si === 4) return Number(score >= min);
    const key = `${lengths.slice(si)}:${score}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let weight = 0;
    for (const [points, list] of holdings[si]!.get(lengths[si]!) ?? []) {
      weight += list.length * count(lengths, si + 1, score + points);
    }
    memo.set(key, weight);
    return weight;
  };
  let total = 0;
  const patterns = shape.members().map(lengths => ({ lengths, end: total += count(lengths, 0, 0) }));
  if (total <= 0) {
    throw new Error(`SmartStack 无解：座位 ${spec.seat} 在 shape=${spec.shape} ${spec.evaluator ?? 'hcp'} ${min}-${max} 下没有合法手牌`);
  }

  return {
    total,
    sample(rng: Rng) {
      // A full hand space can exceed 2^32. Combine two draws before unranking.
      const fraction = (Math.floor(rng.next() * 0x200000) + rng.next()) / 0x200000;
      let ticket = Math.floor(fraction * total);
      let lo = 0, hi = patterns.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (patterns[mid]!.end > ticket) hi = mid;
        else lo = mid + 1;
      }
      const { lengths } = patterns[lo]!;
      ticket -= patterns[lo - 1]?.end ?? 0;
      let score = 0;
      const hand = emptyDeal().N;
      for (let si = 0; si < 4; si += 1) {
        const suit = SUITS[si]!;
        for (const [points, list] of holdings[si]!.get(lengths[si]!)!) {
          const suffix = count(lengths, si + 1, score + points);
          if (ticket >= list.length * suffix) {
            ticket -= list.length * suffix;
            continue;
          }
          hand[suit] = [...list[Math.floor(ticket / suffix)]!].sort((a, b) => rankOrder(b) - rankOrder(a));
          ticket %= suffix;
          score += points;
          break;
        }
      }
      return hand;
    },
  };
}

export function dealWithSmartStack(
  stackedSeat: Seat,
  stackedHand: Deal['N'],
  fixed: Partial<Record<Card, Seat>>,
  rng: Rng,
): Deal {
  const deal = emptyDeal();
  const used = new Set<Card>();
  for (const suit of SUITS) {
    deal[stackedSeat][suit] = [...stackedHand[suit]];
    for (const rank of stackedHand[suit]) used.add(`${suit}${rank}` as Card);
  }
  const counts: Record<Seat, number> = { N: 0, E: 0, S: 0, W: 0 };
  counts[stackedSeat] = 13;
  for (const [card, seat] of Object.entries(fixed) as Array<[Card, Seat]>) {
    if (seat === stackedSeat) continue;
    deal[seat][cardSuit(card)].push(cardRank(card));
    counts[seat] += 1;
    used.add(card);
  }
  const rest = shuffle(rng, fullDeck().filter((card) => !used.has(card)));
  let k = 0;
  for (const seat of ['N', 'E', 'S', 'W'] as const) {
    if (seat === stackedSeat) continue;
    while (counts[seat] < 13) {
      const card = rest[k++]!;
      deal[seat][cardSuit(card)].push(cardRank(card));
      counts[seat] += 1;
    }
    for (const suit of SUITS) {
      deal[seat][suit].sort((a, b) => rankOrder(b) - rankOrder(a));
    }
  }
  return deal;
}

export function inferSmartStack(constraint: { kind: string; of?: unknown; pattern?: string; name?: string; min?: number; max?: number } | undefined): Omit<SmartStackSpec, 'seat'> | null {
  if (!constraint) return null;
  let shape: string | undefined;
  let evaluator: SmartStackSpec['evaluator'] | undefined;
  let min: number | undefined;
  let max: number | undefined;
  const walk = (node: { kind?: string; of?: unknown; pattern?: string; name?: string; min?: number; max?: number }) => {
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'and' && Array.isArray(node.of)) {
      node.of.forEach((child) => walk(child as typeof node));
      return;
    }
    if (node.kind === 'shape' && typeof node.pattern === 'string') shape = node.pattern;
    if (node.kind === 'hcp') {
      evaluator = 'hcp';
      min = node.min;
      max = node.max;
    }
    if (node.kind === 'eval' && (node.name === 'hcp' || node.name === 'controls' || node.name === 'top3')) {
      evaluator = node.name;
      min = node.min;
      max = node.max;
    }
  };
  walk(constraint);
  if (!shape) return null;
  return { shape, evaluator: evaluator ?? 'hcp', min, max };
}

