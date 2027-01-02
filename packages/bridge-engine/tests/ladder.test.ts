import { describe, expect, it } from 'vitest';
import { parseHand, type Deal, type Seat } from '@hayato/bridge-core';
import { loadSystem, normalizeSystemDoc } from '@hayato/bridge-system';
import type { SystemDoc } from '@hayato/bridge-system';
import { chooseBid, chooseBidAsync, emptyKnowledge } from '../src';

/**
 * 需求对应：D5 / D31-D34（规则质量与裁决分层）；设计 08 §5 裁决分层 v2。
 */
const rule = (id: string, extra: Record<string, unknown>) => ({ id, priority: 10, explain: id, ...extra });
const doc = (states: unknown[]): SystemDoc => normalizeSystemDoc({
  schemaVersion: 1, id: 't', name: 'T', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states }],
});

// 15-17 HCP 且 4+ ♦：手牌 14 HCP / 4 ♦ → 两条规则都差一点（软拟合分数相同）
const softDoc = doc([
  {
    id: 'open', pattern: '?',
    rules: [
      rule('r_3nt', { call: '3NT', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'S', min: 5 }] } }),
      rule('r_4s', { call: '4S', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'D', min: 5 }] } }),
    ],
  },
]);

const hand = parseHand('AQ32.KJ2.AQ32.32'); // 16 HCP / 4-3-4-2：点数满足，两条规则各差 1 张套长（软分 0.65 相同）
const req = (config?: object) => ({
  system: loadSystem(softDoc), auction: [], dealer: 'N' as Seat, vulnerability: 'None' as const,
  seat: 'N' as Seat, hand, knowledge: emptyKnowledge(), ...(config ? { config } : {}),
});

const deal: Deal = {
  N: parseHand('AKQ2.KQ2.A432.32'),
  E: parseHand('J543.J43.J5.J654'),
  S: parseHand('T98.T98.KQ76.T98'),
  W: parseHand('76.A765.T98.AKQJ'),
};

describe('decision ladder v2: soft degradation & arbitration (D5/D32)', () => {
  it('degrades to best soft-fit candidate instead of fallback (mode=soft, degraded=true)', () => {
    const d = chooseBid(req());
    expect(d.mode).toBe('soft');
    expect(d.call).toBe('3NT');
    expect(d.ruleId).toBe('r_3nt');
    expect(d.modeDetail?.degraded).toBe(true);
  });

  it('respects degradeToSoft=false → skips soft degradation and uses natural fallback', () => {
    const d = chooseBid(req({ fastPath: { degradeToSoft: false } }));
    expect(d.mode).toBe('fallback');
    expect(d.call).not.toBe('P');
    expect(d.explain).toMatch(/自然 fallback/);
  });

  it('hard match still beats soft candidates', () => {
    const hardDoc = doc([
      {
        id: 'open', pattern: '?',
        rules: [
          rule('r_3nt', { call: '3NT', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'S', min: 5 }] } }),
          rule('r_2c', { call: '2C', priority: 20, requires: { kind: 'hcp', min: 14, max: 17 } }),
        ],
      },
    ]);
    const d = chooseBid({ ...req(), system: loadSystem(hardDoc) });
    expect(d.mode).toBe('hard');
    expect(d.call).toBe('2C');
  });

  it('chooses the soft candidate whose simulated contracts gain IMPs (arbitrated)', async () => {
    const calls: string[] = [];
    const solver = {
      async ddTable() {
        calls.push('dd');
        return {
          tricks: {
            S: { N: 10, E: 3, S: 10, W: 3 }, H: { N: 7, E: 6, S: 7, W: 6 },
            D: { N: 8, E: 5, S: 8, W: 5 }, C: { N: 7, E: 6, S: 7, W: 6 },
            NT: { N: 8, E: 5, S: 8, W: 5 },
          },
        };
      },
    };
    const sampler = {
      sampleDeals(input: { count: number }) {
        return Array.from({ length: Math.min(input.count, 3) }, () => deal);
      },
    };
    const d = await chooseBidAsync(req(), { solver, sampler });
    expect(calls.length).toBeGreaterThan(0);
    expect(d.mode).toBe('arbitrated');
    expect(d.call).toBe('4S');
    expect(d.arbitration?.overturned).toBe(true);
    expect(d.arbitration?.chosen).toBe('4S');
    expect(d.arbitration?.fastPathWinner).toBe('3NT');
    expect(d.arbitration?.samples).toBe(3);
  });

  it('keeps the soft winner when arbitration gain is insignificant or solver unavailable', async () => {
    const noPorts = await chooseBidAsync(req(), {});
    expect(noPorts.mode).toBe('soft');
    expect(noPorts.arbitration).toBeUndefined();

    const flatSolver = {
      async ddTable() {
        const t = { N: 8, E: 5, S: 8, W: 5 };
        return { tricks: { S: t, H: t, D: t, C: t, NT: t } };
      },
    };
    const sampler = { sampleDeals: (i: { count: number }) => Array.from({ length: Math.min(i.count, 2) }, () => deal) };
    const d = await chooseBidAsync(req(), { solver: flatSolver, sampler });
    expect(d.mode).toBe('soft');
    expect(d.arbitration?.overturned).toBe(false);
    expect(d.call).toBe('3NT');
  });

  it('never Passes out of a game-forcing auction on fallback (user-reported bug)', () => {
    const only: SystemDoc = normalizeSystemDoc({
      schemaVersion: 1, id: 'gf-fallback', name: 'GF', version: 1, config: {}, conventions: {},
      trees: [{ id: 'main', states: [
        { id: 's1', pattern: '1H - P - 2C - P - 2H - P - ?', rules: [
          rule('r_impossible', { call: '7NT', requires: { kind: 'hcp', min: 35, max: 37 } }),
        ] },
      ] }],
    });
    const loaded = loadSystem(only);
    const k = emptyKnowledge();
    k.bySeat.N.establishes = { forcing: 'game', gameForce: true, asking: null };
    const d = chooseBid({ system: loaded, auction: ['1H', 'P', '2C', 'P', '2H', 'P'], dealer: 'N', vulnerability: 'None', seat: 'S', hand: parseHand('AQ32.KQ2.A432.32'), knowledge: k });
    expect(d.mode).toBe('fallback');
    expect(['2S', '2NT', '3C', '3D', '3H', '3NT', '4H']).toContain(d.call);
    expect(d.candidates.find((c) => c.isFallback)?.exclusion?.reason).toMatch(/逼局/);
  });

  it('aborts arbitration on timeout and keeps the soft decision', async () => {
    let ticks = 0;
    const clock = { now: () => (ticks += 1000) };
    const solver = {
      async ddTable() {
        return { tricks: { S: { N: 10, E: 3, S: 10, W: 3 }, H: { N: 7, E: 6, S: 7, W: 6 }, D: { N: 8, E: 5, S: 8, W: 5 }, C: { N: 7, E: 6, S: 7, W: 6 }, NT: { N: 8, E: 5, S: 8, W: 5 } } };
      },
    };
    const sampler = { sampleDeals: (i: { count: number }) => Array.from({ length: Math.min(i.count, 5) }, () => deal) };
    const d = await chooseBidAsync(req(), { solver, sampler, clock });
    expect(d.mode).toBe('soft');
    expect(d.arbitration?.overturned).toBe(false);
  });
});
