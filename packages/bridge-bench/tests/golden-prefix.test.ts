import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS, normalizeSystemDoc } from '@hayato/bridge-system';
import { runGoldenCase, type GoldenCase } from '../src/golden';
import { checkGate, collectGateMetrics } from '../src/gate';

/**
 * 需求对应：D22（验证/回归）、D34（质量目标）；设计 08 §6.2 自动黄金 + §6.3 门禁。
 */
const doc = BUILTIN_SYSTEMS[0]!;
// 已知合法牌局与 1♥ 开叫后 2♣ 2/1 应叫、开叫人 2♥ 再叫、应叫人 3♥（3+ 支持，逼局）
const DEAL = 'N:KQJ2.KJ432.Q2.A3 T9876.T987.93.T9 A5.AQ6.A84.KQJ52 43.5.KJT765.8764';

describe('golden prefix (D22)', () => {
  it('runs expected steps after an explicit prefix (mid-auction position)', () => {
    const c: GoldenCase = {
      id: 'prefix-1h-2c-2h-3h',
      dealer: 'N', vulnerability: 'None', deal: DEAL,
      prefix: ['1H', 'P', '2C', 'P', '2H', 'P'],
      // 2/1 已逼局：S 的 3♥ = 3+ 支持继续逼局；N 不能 Pass 出局（通用逼局后缀加叫到 4♥）
      expected: [{ seat: 'S', call: '3H', mode: 'hard' }, { seat: 'W', call: 'P' }, { seat: 'N', call: '4H', mode: 'hard' }],
      stopAfter: true,
    };
    const res = runGoldenCase(doc, c, 'test');
    expect(res.pass, res.failure).toBe(true);
    expect(res.steps).toBe(3);
  });

  it('rejects an illegal prefix with a clear failure', () => {
    const c: GoldenCase = {
      id: 'prefix-illegal', dealer: 'N', vulnerability: 'None', deal: DEAL,
      prefix: ['1H', 'P', '1S', 'P', '1S'], // 最后 1S 低于 1S? 实际是重复 1S（非法：不再高于 1S）
      expected: [{ seat: 'N', call: 'P' }],
    };
    const res = runGoldenCase(doc, c, 'test');
    expect(res.pass).toBe(false);
    expect(res.failure).toContain('prefix');
  });

  it('keeps legacy cases (no prefix) behavior unchanged', () => {
    const tiny = normalizeSystemDoc({
      schemaVersion: 1, id: 'tiny', name: 'Tiny', version: 1, config: {}, conventions: {},
      trees: [{ id: 'main', states: [{ id: 'open', pattern: '?', rules: [
        { id: 'r1', priority: 10, call: '1S', requires: { kind: 'hcp', min: 12, max: 21 }, explain: '1S' },
        { id: 'r2', priority: 1, call: 'P', requires: { kind: 'hcp', min: 0, max: 11 }, explain: 'P' },
      ] }] }],
    });
    const loaded = runGoldenCase(tiny, {
      id: 'tiny', dealer: 'N', vulnerability: 'None', deal: DEAL,
      expected: [{ call: '1S', ruleId: 'r1', mode: 'hard' }],
    } as GoldenCase, 'test');
    // 未结束（只断言 1 步）→ 旧行为要求结尾叫牌结束
    expect(loaded.pass).toBe(false);
    expect(loaded.failure).toContain('期望用例已结束');
  });
});

describe('gap gate (D34)', () => {
  it('collects metrics from a baseline-shaped snapshot and checks min/max thresholds', () => {
    const snapshot: any = {
      golden: { passed: 6, total: 6, failed: 0, modeCounts: { hard: 10, fallback: 0 } },
      bridgeBidder: {
        total: 557, pass: 420, passRate: 0.754, fallback: 100, fallbackRate: 0.18, errors: 0, degraded: 5,
        modeCounts: {}, byKind: {}, byFile: [],
        allConventions: { pass: 440, passRate: 0.79, fallback: 90, fallbackRate: 0.16, errors: 0, degraded: 0, modeCounts: {}, byKind: {} },
      },
      selfPlay: { deals: 120, decisions: 855, fallbacks: 80, fallbackRate: 0.0936, noStateFallbacks: 4, noStateShareOfFallback: 0.05, degraded: 10, modeCounts: {}, errors: 0 },
      perf: { loadSystemMs: 7, chooseBidMs: 0.3, dealMs: 0.5, dealAttemptsAvg: 10 },
    };
    const metrics = collectGateMetrics(snapshot);
    expect(metrics['bb.passRate']).toBeCloseTo(75.4, 1);
    expect(metrics['bb.fallbackRate']).toBeCloseTo(18, 1);
    expect(metrics['golden.passedPct']).toBe(100);
    expect(metrics['selfPlay.noStateShareOfFallback']).toBeCloseTo(5, 1);
    expect(metrics['bb.errors']).toBe(0);

    const gate = {
      schemaVersion: 1,
      min: { 'bb.passRate': 75, 'bb.allConventions.passRate': 78, 'golden.passedPct': 100 },
      max: { 'bb.fallbackRate': 20, 'bb.errors': 0, 'selfPlay.fallbackRate': 10, 'selfPlay.noStateShareOfFallback': 5, 'selfPlay.errors': 0, 'perf.chooseBidMs': 1.5, 'perf.loadSystemMs': 25 },
    };
    const ok = checkGate(snapshot, gate);
    expect(ok.ok, JSON.stringify(ok.violations)).toBe(true);
    expect(ok.violations).toEqual([]);

    const failing = checkGate({ ...snapshot, bridgeBidder: { ...snapshot.bridgeBidder, passRate: 0.5, fallbackRate: 0.4 } }, gate);
    expect(failing.ok).toBe(false);
    expect(failing.violations.map((v) => v.metric).sort()).toEqual(['bb.fallbackRate', 'bb.passRate']);

    const missing = checkGate({ golden: { passed: 6, total: 6 } }, gate);
    expect(missing.ok).toBe(false);
    expect(missing.violations.some((v) => v.metric === 'bb.passRate' && /缺少/.test(v.message))).toBe(true);
  });
});
