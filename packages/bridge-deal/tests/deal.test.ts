import { describe, expect, it } from 'vitest';
import { createRng, dealToPbn, fullDeck, handHcp, parseDealPbn, type Deal } from '@hayato/bridge-core';
import { C, handView } from '@hayato/bridge-constraints';
import {
  DealSpecError, DealUnsatisfiableError, createSampler, dealConstrained, explainDealFailure,
  generateDeals, validateDealSpec, type DealSpec,
} from '../src';

const fixedHandNorth = handView(parseDealPbn('N:AKQJT98765432... E:... S:... W:...').deal.N);

describe('deal validation & predeal', () => {
  it('validates specs and normalizes', () => {
    const spec = validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: 'abc' });
    expect(spec.maxAttempts).toBe(200000);
    expect(() => validateDealSpec({ dealer: 'X', vulnerability: 'None', seed: 'a' })).toThrowError(DealSpecError);
    expect(() => validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: '' })).toThrowError(DealSpecError);
    expect(() => validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: 'a', maxAttempts: 0 })).toThrowError(DealSpecError);
    expect(() => validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: 'a', predeal: ['N:SA', 'N:SA'] })).toThrowError(/重复/);
    expect(() => validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: 'a', predeal: ['N:SA'], fixedCards: { SA: 'E' } })).toThrowError(/FIXED_CARD_CONFLICT|固定/);
  });

  it('rejects too many fixed cards', () => {
    const predeal = [`N:${fullDeck().slice(0, 14).join(' ')}`];
    expect(() => validateDealSpec({ dealer: 'N', vulnerability: 'None', seed: 'a', predeal })).toThrowError(/最多 13/);
  });
});

describe('dealConstrained', () => {
  it('is deterministic for the same seed', () => {
    const spec: DealSpec = { dealer: 'N', vulnerability: 'None', seed: 'seed-1', seats: { S: C.hcp(15, 17) } };
    const a = dealConstrained(spec);
    const b = dealConstrained(spec);
    expect(a).toEqual(b);
    expect(a.attempts).toBeGreaterThanOrEqual(1);
    const c = dealConstrained({ ...spec, seed: 'seed-2' });
    expect(dealToPbn(c.deal)).not.toBe(dealToPbn(a.deal));
  });

  it('always returns a legal complete deal satisfying constraints and fixed cards', () => {
    const spec: DealSpec = {
      dealer: 'E', vulnerability: 'All', seed: 'x',
      seats: {
        S: C.and(C.hcp(15, 17), C.shape('(4333)')),
        N: C.hcp(10, 20),
      },
      fixedCards: { SA: 'S', 'HK': 'N' },
      predeal: ['W:HQ HJ'],
    };
    for (let i = 0; i < 20; i += 1) {
      const r = dealConstrained({ ...spec, seed: `x#${i}` });
      const pbn = parseDealPbn(dealToPbn(r.deal));
      expect(pbn.errors).toEqual([]);
      expect(handHcp(r.deal.S)).toBeGreaterThanOrEqual(15);
      expect(handHcp(r.deal.S)).toBeLessThanOrEqual(17);
      expect(r.deal.S.S.length + r.deal.S.H.length + r.deal.S.D.length + r.deal.S.C.length).toBe(13);
      expect(r.deal.S.S).toContain('A');
      expect(r.deal.N.H).toContain('K');
      expect(r.deal.W.H).toContain('Q');
      expect(r.deal.W.H).toContain('J');
    }
  });

  it('supports accept predicate and reports unsatisfiable', () => {
    const spec: DealSpec = { dealer: 'N', vulnerability: 'None', seed: 's', maxAttempts: 500, seats: { S: C.hcp(25, 37), N: C.hcp(25, 37), E: C.hcp(25, 37) } };
    expect(() => dealConstrained(spec)).toThrowError(DealUnsatisfiableError);
    try {
      dealConstrained(spec);
    } catch (e) {
      const err = e as DealUnsatisfiableError;
      expect(err.code).toBe('DEAL_UNSATISFIABLE');
      expect(err.attempts).toBe(500);
      expect(err.hint.length).toBeGreaterThan(0);
    }
    expect(() => dealConstrained({ ...spec, seats: undefined, accept: () => false, maxAttempts: 10 })).toThrowError(DealUnsatisfiableError);
  });

  it('diagnoses impossible constraints with hints', () => {
    const spec: DealSpec = { dealer: 'N', vulnerability: 'None', seed: 'z', maxAttempts: 200 };
    const hints = explainDealFailure({ ...spec, seats: { S: C.and(C.hcp(20, 21), C.hcp(5, 6)) } }, 2000);
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.some((h) => h.includes('座位 S'))).toBe(true);
    void fixedHandNorth;
  });

  it('generates deterministic batches', () => {
    const spec: DealSpec = { dealer: 'N', vulnerability: 'None', seed: 'batch', seats: { N: C.hcp(10, 15) } };
    const a = generateDeals(spec, 5);
    const b = generateDeals(spec, 5);
    expect(a.map((r) => dealToPbn(r.deal))).toEqual(b.map((r) => dealToPbn(r.deal)));
    expect(new Set(a.map((r) => dealToPbn(r.deal))).size).toBe(5);
  });

  it('samples deals for arbitration', () => {
    const sampler = createSampler();
    const hand = parseDealPbn('N:AKQJT98765432... E:... S:... W:...').deal.N;
    const deals = sampler.sampleDeals({ fixedSeat: 'N', fixedHand: hand, seatConstraints: { S: C.hcp(10, 12) }, count: 5, seed: 's' });
    expect(deals.length).toBe(5);
    for (const d of deals) {
      expect(dealToPbn(d)).toContain('AKQJT98765432');
      expect(handView(d.S).hcp()).toBeGreaterThanOrEqual(10);
    }
  });

  it('fast enough for typical constraints', () => {
    const t0 = Date.now();
    const rng = createRng('perf');
    for (let i = 0; i < 100; i += 1) {
      dealConstrained({ dealer: 'N', vulnerability: 'None', seed: `p${i}`, seats: { S: C.hcp(15, 17), N: C.len('S', 5) } });
    }
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(3000);
    void rng;
    void (null as unknown as Deal);
  });
});

describe('dead options cleanup (需求 D28)', () => {
  it('preferBalanced 不再作为死配置被接受（显式拒绝并提示已移除）', () => {
    expect(() => validateDealSpec({
      dealer: 'N', vulnerability: 'None', seed: 'a', preferBalanced: true,
    } as never)).toThrowError(/preferBalanced/);
  });
});

