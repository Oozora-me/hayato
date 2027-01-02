import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { handHcp, parseCard, parseDealPbn } from '@hayato/bridge-core';
import { C, matchShape, Shape } from '@hayato/bridge-constraints';
import { dealConstrained, inferSmartStack } from '../src';

/** 需求对应：D28/D36（发牌器对照 Redeal：预置牌语法、SmartStack、稀有约束）。 */
describe('Redeal parity: predeal syntax (D28/D36)', () => {
  it('accepts Redeal 4-suit-group predeal (N: - KQJT62 T9876 84) and fixes those cards', () => {
    const result = dealConstrained({
      dealer: 'S', vulnerability: 'None', seed: 'redeal-predeal-1',
      predeal: ['N: - KQJT62 T9876 84'],
    });
    const hand = result.deal.N;
    expect(hand.S).toEqual([]);
    expect([...hand.H].sort()).toEqual([...'KQJT62'].sort());
    expect([...hand.D].sort()).toEqual([...'T9876'].sort());
    expect([...hand.C].sort()).toEqual([...'84'].sort());
    // 其余三家合法 13 张且无重复
    const all = (['N', 'E', 'S', 'W'] as const).flatMap((seat) =>
      (['S', 'H', 'D', 'C'] as const).flatMap((suit) => result.deal[seat][suit].map((r) => `${suit}${r}`)),
    );
    expect(new Set(all).size).toBe(52);
    expect(parseCard(all[0]!)).toBeTruthy();
  });

  it('still accepts the existing N: SA SK SQ form and rejects duplicate cards', () => {
    const r = dealConstrained({ dealer: 'N', vulnerability: 'None', seed: 'predeal-old', predeal: ['S: SA SK SQ'] });
    expect(r.deal.S.S).toEqual(expect.arrayContaining(['A', 'K', 'Q']));
    expect(() => dealConstrained({ dealer: 'N', vulnerability: 'None', seed: 'dup', predeal: ['S: SA', 'N: SA'] })).toThrow(/重复/);
  });
});

describe('Redeal parity: SmartStack rare shapes (D28/D36)', () => {
  it('D36: repeated seeds reuse a compiled shape without bypassing input validation', () => {
    const from = vi.spyOn(Shape, 'from');
    const spec = { dealer: 'N', vulnerability: 'None', seed: 0, smartStack: { seat: 'S', shape: '(54)xx', evaluator: 'controls', min: 5 } } as const;
    try {
      dealConstrained(spec);
      from.mockClear();
      dealConstrained({ ...spec, seed: 1 });
      expect(from).not.toHaveBeenCalled();
      expect(() => dealConstrained({ ...spec, smartStack: { ...spec.smartStack, min: -1 } })).toThrow();
    } finally {
      from.mockRestore();
    }
  });

  it('[D28] infers SmartStack from a shape plus controls or top3, not only HCP', () => {
    expect(inferSmartStack({
      kind: 'and',
      of: [{ kind: 'shape', pattern: '7xxx' }, { kind: 'eval', name: 'controls', min: 5, max: 6 }],
    })).toEqual({ shape: '7xxx', evaluator: 'controls', min: 5, max: 6 });
    expect(inferSmartStack({
      kind: 'and',
      of: [{ kind: 'shape', pattern: '6xxx' }, { kind: 'eval', name: 'top3', min: 2, max: 3 }],
    })).toEqual({ shape: '6xxx', evaluator: 'top3', min: 2, max: 3 });
  });

  it('[D36] additive evaluators share neither weights nor cache entries; predeals survive', () => {
    for (const evaluator of ['controls', 'top3', [1]] as const) {
      const { deal, attempts } = dealConstrained({
        dealer: 'N', vulnerability: 'None', seed: 'vector', predeal: ['N: SA', 'E: HA'],
        smartStack: { seat: 'N', shape: 'balanced-(4333)', min: 3, max: 3, evaluator }, maxAttempts: 1,
      });
      const ranks = Object.values(deal.N).flat();
      expect(attempts).toBe(1);
      expect(deal.E.H).toContain('A');
      expect(deal.N.S).toContain('A');
      const weights = evaluator === 'controls' ? [2, 1] : evaluator === 'top3' ? [1, 1, 1] : evaluator;
      expect(ranks.reduce((sum, r) => sum + (weights['AKQJT98765432'.indexOf(r)] ?? 0), 0)).toBe(3);
    }
  });

  it('[D28] SmartStack deals a 7-card suit with 20-22 HCP in few attempts and is seed-stable', () => {
    const spec = {
      dealer: 'N' as const,
      vulnerability: 'None' as const,
      seed: 'smartstack-7xxx-20-22',
      seats: { S: C.and(C.shape('7xxx'), C.hcp(20, 22)) },
      smartStack: { seat: 'S' as const, shape: '7xxx', evaluator: 'hcp' as const, min: 20, max: 22 },
      maxAttempts: 200,
    };
    const a = dealConstrained(spec);
    const b = dealConstrained(spec);
    expect(a.deal).toEqual(b.deal);
    expect(a.attempts).toBeLessThanOrEqual(20);
    const lengths: [number, number, number, number] = [
      a.deal.S.S.length, a.deal.S.H.length, a.deal.S.D.length, a.deal.S.C.length,
    ];
    expect(matchShape('7xxx', lengths)).toBe(true);
    expect(handHcp(a.deal.S)).toBeGreaterThanOrEqual(20);
    expect(handHcp(a.deal.S)).toBeLessThanOrEqual(22);
    const all = (['N', 'E', 'S', 'W'] as const).flatMap((seat) =>
      (['S', 'H', 'D', 'C'] as const).flatMap((suit) => a.deal[seat][suit].map((r) => `${suit}${r}`)),
    );
    expect(new Set(all).size).toBe(52);
  });

  it('[D28] SmartStack respects predeal and still satisfies remaining seat constraints', () => {
    const result = dealConstrained({
      dealer: 'S',
      vulnerability: 'None',
      seed: 'smartstack-predeal',
      predeal: ['S: SA SK'],
      seats: {
        S: C.and(C.shape('6xxx'), C.hcp(16, 20)),
        N: C.hcp(8, 16),
      },
      smartStack: { seat: 'S', shape: '6xxx', evaluator: 'hcp', min: 16, max: 20 },
      maxAttempts: 400,
    });
    expect(result.deal.S.S).toEqual(expect.arrayContaining(['A', 'K']));
    expect(matchShape('6xxx', [
      result.deal.S.S.length, result.deal.S.H.length, result.deal.S.D.length, result.deal.S.C.length,
    ])).toBe(true);
    expect(handHcp(result.deal.S)).toBeGreaterThanOrEqual(16);
    expect(handHcp(result.deal.S)).toBeLessThanOrEqual(20);
    expect(handHcp(result.deal.N)).toBeGreaterThanOrEqual(8);
    expect(handHcp(result.deal.N)).toBeLessThanOrEqual(16);
    expect(parseDealPbn).toBeTruthy();
  });
});

describe('Redeal parity: distribution vs Redeal (D36)', () => {
  it.runIf(existsSync('../../.cache/redeal/redeal/redeal.py'))('[D36] South 15-17 balanced HCP and shape frequencies match Redeal within sampling tolerance', async () => {
    const { spawnSync } = await import('node:child_process');
    const py = spawnSync('python3', ['-c', REDEAL_SAMPLE_SCRIPT], {
      encoding: 'utf8',
      env: { ...process.env, PYTHONPATH: `${process.cwd()}/../../.cache/redeal` },
    });
    if (py.status !== 0) {
      throw new Error(`Redeal 对照脚本失败：${py.stderr || py.stdout}`);
    }
    const redeal = JSON.parse(py.stdout) as { hcp: Record<string, number>; shape: Record<string, number>; n: number };
    const ours = { hcp: { 15: 0, 16: 0, 17: 0 } as Record<string, number>, shape: { '4333': 0, '4432': 0, '5332': 0 } as Record<string, number>, n: 800 };
    for (let i = 0; i < ours.n; i += 1) {
      const result = dealConstrained({
        dealer: 'S',
        vulnerability: 'None',
        seed: `redeal-diff-${i}`,
        seats: { S: C.and(C.hcp(15, 17), C.shape('balanced')) },
      });
      const hcp = String(handHcp(result.deal.S));
      ours.hcp[hcp] = (ours.hcp[hcp] ?? 0) + 1;
      const key = [result.deal.S.S.length, result.deal.S.H.length, result.deal.S.D.length, result.deal.S.C.length]
        .sort((a, b) => b - a).join('');
      ours.shape[key] = (ours.shape[key] ?? 0) + 1;
    }
    for (const bucket of ['15', '16', '17']) {
      const a = (ours.hcp[bucket] ?? 0) / ours.n;
      const b = (redeal.hcp[bucket] ?? 0) / redeal.n;
      expect(Math.abs(a - b), `HCP ${bucket}`).toBeLessThan(0.08);
    }
    for (const bucket of ['4333', '4432', '5332']) {
      const a = (ours.shape[bucket] ?? 0) / ours.n;
      const b = (redeal.shape[bucket] ?? 0) / redeal.n;
      expect(Math.abs(a - b), `shape ${bucket}`).toBeLessThan(0.10);
    }
  }, 60_000);
});

const REDEAL_SAMPLE_SCRIPT = `
import json, os, sys, random
random.seed(1701)
sys.path.insert(0, os.environ.get("PYTHONPATH","").split(os.pathsep)[0])
from redeal.redeal import Deal, Shape
balanced = Shape("(4333)") + Shape("(4432)") + Shape("(5332)")
dealer = Deal.prepare({})
hcp = {"15":0,"16":0,"17":0}
shape = {"4333":0,"4432":0,"5332":0}
n = 800
for _ in range(n):
    deal = dealer(lambda d: d[2].hcp in (15,16,17) and d[2].shape in balanced, tries=200000)
    hcp[str(deal[2].hcp)] += 1
    key = "".join(str(x) for x in sorted(deal[2].shape, reverse=True))
    shape[key] = shape.get(key, 0) + 1
print(json.dumps({"hcp": hcp, "shape": shape, "n": n}))
`;
