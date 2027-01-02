import { describe, expect, it } from 'vitest';
import { parseHand, createRng, fullDeck } from '@hayato/bridge-core';
import {
  C, ConstraintError, DEFAULT_SOFT_WEIGHTS, createRegistry, describe as describeC, evaluate, handView,
  handViewFromCards, matchShape, matches, negate, parseShape, scoreSoft, simplify, toNnf, validateConstraint,
  type Constraint,
} from '../src';

const hv = (text: string) => handView(parseHand(text));
// 17 HCP，牌型 4-3-3-3（C3 H3 D4 S3）
const balanced = hv('KQ4.AJ3.KQ42.Q95');

describe('constraint validation', () => {
  it('validates ranges, shapes, holds and refs structure', () => {
    expect(() => validateConstraint(C.hcp(15, 17))).not.toThrow();
    expect(() => validateConstraint(C.hcp(17, 15))).toThrowError(ConstraintError);
    expect(() => validateConstraint(C.hcp(40))).toThrowError(ConstraintError);
    expect(() => validateConstraint(C.len('S', 5))).not.toThrow();
    expect(() => validateConstraint(C.len('S', 0, 14))).toThrowError(ConstraintError);
    expect(() => validateConstraint({ kind: 'holds', cards: ['ZZ'] } as unknown as Constraint)).toThrowError(ConstraintError);
    expect(() => validateConstraint({ kind: 'wat' } as unknown as Constraint)).toThrowError(ConstraintError);
  });
});

describe('shape patterns', () => {
  it('parses and matches ordered, permuted and wildcard patterns', () => {
    expect(matchShape('4333', [4, 3, 3, 3])).toBe(true);
    expect(matchShape('4333', [3, 4, 3, 3])).toBe(false);
    expect(matchShape('(4333)', [3, 4, 3, 3])).toBe(true);
    expect(matchShape('(4333)', [4, 4, 3, 2])).toBe(false);
    expect(matchShape('x55x', [2, 5, 5, 4])).toBe(true);
    expect(matchShape('(54)xx', [4, 5, 0, 4])).toBe(true);
    expect(matchShape('(54)xx', [5, 4, 1, 3])).toBe(true);
    expect(matchShape('(54)xx', [5, 5, 2, 1])).toBe(false);
    expect(() => parseShape('433')).toThrowError();
    expect(() => parseShape('(4333')).toThrowError();
    expect(() => parseShape('43333')).toThrowError();
  });
});

describe('hard evaluate', () => {
  it('evaluates atoms and combinators', () => {
    expect(matches(C.hcp(15, 17), balanced)).toBe(true);
    expect(matches(C.hcp(12, 14), balanced)).toBe(false);
    expect(matches(C.len('S', 3, 3), balanced)).toBe(true);
    expect(matches(C.shape('(4432)'), balanced)).toBe(false);
    expect(matches(C.shape('(4333)'), balanced)).toBe(true);
    expect(matches(C.holds(['SA']), balanced)).toBe(false);
    expect(matches(C.holds(['SK', 'SQ']), balanced)).toBe(true);
    expect(matches(C.holds(['SA', 'SK'], false), balanced)).toBe(true);
    expect(matches(C.not(C.hcp(12, 14)), balanced)).toBe(true);
    expect(matches(C.and(C.hcp(10, 20), C.or(C.shape('(4333)'), C.shape('(4423)'))), balanced)).toBe(true);
  });

  it('evaluates evaluator registry and refs', () => {
    const ctx = { refs: { bal: C.shape('(4333)'), min: C.hcp(12) } };
    expect(matches(C.and({ kind: 'ref', name: 'bal' }, { kind: 'ref', name: 'min' }), balanced, ctx)).toBe(true);
    expect(() => matches({ kind: 'ref', name: 'nope' }, balanced)).toThrowError(ConstraintError);
    expect(() =>
      matches({ kind: 'ref', name: 'a' }, balanced, { refs: { a: { kind: 'ref', name: 'b' }, b: { kind: 'ref', name: 'a' } } }),
    ).toThrowError(/成环/);
    const reg = createRegistry([{ name: 'double', evaluate: (h) => h.hcp() * 2, describe: () => '两倍 HCP' }]);
    expect(matches({ kind: 'eval', name: 'double', min: 30, max: 40 }, balanced, { registry: reg })).toBe(true);
    expect(() => matches({ kind: 'eval', name: 'missing', min: 1 }, balanced)).toThrowError(ConstraintError);
    expect(matches({ kind: 'eval', name: 'controls', min: 4 }, balanced)).toBe(true);
  });

  it('returns violations with distance for diagnostics', () => {
    const r = evaluate(C.hcp(18, 20), balanced);
    expect(r.ok).toBe(false);
    expect(r.violations[0]?.distance).toBe(1);
    expect(r.violations[0]?.message).toContain('HCP');
  });

  it('evaluates seat-scoped constraints', () => {
    const c: Constraint = { kind: 'seat', seat: 'partner', of: C.hcp(15, 17) };
    expect(matches(c, balanced, { seatViews: { partner: hv('AKJ.AKJ.32.432') } })).toBe(true);
    expect(() => matches(c, balanced)).toThrowError(/座位/);
  });
});

describe('soft scoring', () => {
  it('is 1 when hard match passes', () => {
    expect(scoreSoft(C.hcp(15, 17), balanced).score).toBe(1);
  });

  it('decays with distance', () => {
    // 17 HCP 对 18-20 -> 差 1 点 -> 1 - 0.8 = 0.2
    expect(scoreSoft(C.hcp(18, 20), balanced).score).toBeCloseTo(1 - 0.8, 5);
    // S 3 张对 >=4 张 -> 差 1 张 -> 1 - 0.35
    expect(scoreSoft(C.len('S', 4), balanced).score).toBeCloseTo(1 - 0.35, 5);
    const sharp = scoreSoft({ kind: 'suitLength', suit: 'S', min: 4, max: 13, sharp: true }, balanced).score;
    expect(sharp).toBeLessThan(0.7);
    expect(sharp).toBeGreaterThan(0.1);
  });

  it('combines with product / max / not sharpening', () => {
    const c = C.and(C.hcp(18, 20), C.len('S', 4));
    const s = scoreSoft(c, balanced);
    expect(s.score).toBeLessThan(0.3);
    const or = scoreSoft(C.or(C.hcp(20, 21), C.hcp(15, 17)), balanced);
    expect(or.score).toBeGreaterThan(0.5);
    expect(scoreSoft(C.not(C.hcp(10, 12)), balanced).score).toBe(1);
    expect(scoreSoft(C.not(C.hcp(15, 17)), balanced).score).toBeLessThanOrEqual(DEFAULT_SOFT_WEIGHTS.notInnerHit + 0.01);
    expect(scoreSoft(C.true(), balanced).score).toBe(1);
    expect(scoreSoft(C.false(), balanced).score).toBe(0);
  });

  it('stays in [0,1] and is deterministic', () => {
    const constraints: Constraint[] = [C.hcp(20, 21), C.shape('(5521)'), C.holds(['SA', 'SK', 'SQ'])];
    for (const c of constraints) {
      const s = scoreSoft(c, balanced);
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(1);
      expect(scoreSoft(c, balanced)).toEqual(s);
    }
  });
});

describe('describe / negate / nnf / simplify', () => {
  it('describes constraints in Chinese', () => {
    expect(describeC(C.hcp(15, 17))).toBe('15-17 点');
    expect(describeC(C.hcp(12))).toBe('12 点以上');
    expect(describeC(C.len('S', 5))).toBe('黑桃 5 张以上');
    expect(describeC(C.holds(['SA']))).toBe('持有 ♠A');
    expect(describeC(negate(C.holds(['SA'])))).toBe('没有 ♠A');
    expect(describeC(C.and(C.hcp(15, 17), C.len('H', 4)))).toBe('15-17 点 且 红心 4 张以上');
  });

  it('negates and pushes negation to NNF', () => {
    expect(negate(negate(C.hcp(1, 2)))).toEqual(C.hcp(1, 2));
    const nnf = toNnf(negate(C.and(C.hcp(1, 2), C.len('S', 5))));
    expect(nnf.kind).toBe('or');
    for (let i = 0; i < 50; i += 1) {
      const h = handViewFromCards(fullDeck().slice(i, i + 13));
      const base = C.and(C.hcp(4, 20), C.len('S', 3));
      expect(evaluate(toNnf(negate(base)), h).ok).toBe(!evaluate(base, h).ok);
    }
  });

  it('simplifies and/or', () => {
    expect(simplify(C.and(C.true(), C.hcp(1, 2)))).toEqual(C.hcp(1, 2));
    expect(simplify(C.or(C.false(), C.hcp(1, 2)))).toEqual(C.hcp(1, 2));
    expect(simplify(C.or(C.true(), C.hcp(1, 2)))).toEqual(C.true());
    expect(simplify(C.and(C.hcp(1, 2), C.hcp(1, 2)))).toEqual(C.hcp(1, 2));
    expect(simplify(C.not(C.not(C.hcp(1, 2))))).toEqual(C.hcp(1, 2));
  });

  it('rng sanity for hand view', () => {
    const rng = createRng('constraints');
    expect(typeof rng.next()).toBe('number');
    expect(handView(parseHand('AKQJT98765432...')).length('S')).toBe(13);
  });
});

describe('Redeal hand metrics (D28/D36)', () => {
  it('matches Redeal losers, newltc, qp, pt, freakness and suit lengths', () => {
    const registry = createRegistry();
    const hand = hv('AKQJ.T98.765.432');
    expect(registry.get('losers')!.evaluate(hand)).toBe(9);
    expect(registry.get('newltc')!.evaluate(hand)).toBe(9);
    expect(registry.get('qp')!.evaluate(hand)).toBe(6);
    expect(registry.get('pt')!.evaluate(hand)).toBe(4);
    expect(registry.get('freakness')!.evaluate(hand)).toBe(0);
    expect(registry.get('l1')!.evaluate(hand)).toBe(4);
    const half = hv('AJT9.KQ8.765.432');
    expect(registry.get('losers')!.evaluate(half)).toBe(9);
    expect(registry.get('pt')!.evaluate(half)).toBe(4);
    expect(registry.get('qp')!.evaluate(half)).toBe(6);
  });

  it('D28/D36: Redeal Holding metrics apply to one suit: qp, losers, newltc, pt', () => {
    const registry = createRegistry();
    const hand = hv('AKQJ.T98.765.432');
    expect(registry.get('qp')!.evaluate(hand, { suit: 'S' })).toBe(6);
    expect(registry.get('losers')!.evaluate(hand, { suit: 'S' })).toBe(0);
    expect(registry.get('newltc')!.evaluate(hand, { suit: 'H' })).toBe(3);
    expect(registry.get('pt')!.evaluate(hand, { suit: 'S' })).toBe(4);
    expect(registry.get('qp')!.evaluate(hand, { suit: 'C' })).toBe(0);
  });
});
