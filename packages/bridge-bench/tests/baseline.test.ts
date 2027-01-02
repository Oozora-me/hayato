import { describe, expect, it } from 'vitest';
import {
  collectBaseline, diffBaselines, flattenBaseline, renderDiff, type BaselineSnapshot,
} from '../src/baseline';

/**
 * 需求对应：D-001 / D22 验证、D34 质量目标、D39 性能预算。
 * 基线快照用于大改前后逐项对照，必须先有可比指标，才能谈“变好/没退化”。
 */
describe('baseline snapshot (需求 D22/D34/D39)', () => {
  it('collects a machine-readable snapshot without corpus (质量 + 性能指标齐全)', () => {
    const snap = collectBaseline({ bbPath: '/nonexistent-bb-scenarios.json', deals: 2 });
    expect(snap.schemaVersion).toBe(1);
    expect(snap.system.id).toBe('two-over-one-gf');
    expect(snap.system.mainStates).toBeGreaterThan(0);
    expect(snap.system.rules).toBeGreaterThan(snap.system.mainStates);
    expect(snap.golden.total).toBeGreaterThanOrEqual(6);
    expect(snap.golden.passed).toBeGreaterThanOrEqual(1);
    expect(snap.bridgeBidder).toBeNull();
    expect(snap.selfPlay.deals).toBe(2);
    expect(snap.selfPlay.decisions).toBeGreaterThanOrEqual(0);
    expect(snap.selfPlay.fallbackRate).toBeGreaterThanOrEqual(0);
    expect(snap.selfPlay.fallbackRate).toBeLessThanOrEqual(1);
    expect(snap.perf.loadSystemMs).toBeGreaterThan(0);
    expect(snap.perf.chooseBidMs).toBeGreaterThan(0);
    expect(snap.perf.dealMs).toBeGreaterThan(0);
    expect(snap.perf.dealAttemptsAvg).toBeGreaterThanOrEqual(1);
  });

  it('diffs two snapshots with signed deltas and formats percent/ms units', () => {
    const base = collectBaseline({ bbPath: '/nonexistent-bb-scenarios.json', deals: 2 });
    const next: BaselineSnapshot = {
      ...base,
      generatedAt: '2027-01-01T00:00:00.000Z',
      bridgeBidder: {
        total: 100, pass: 60, passRate: 0.6, fallback: 30, fallbackRate: 0.3, errors: 0,
        degraded: 0, modeCounts: { hard: 60, fallback: 30, soft: 10 },
        byKind: {}, byFile: [],
        allConventions: { pass: 65, passRate: 0.65, fallback: 25, fallbackRate: 0.25, errors: 0, degraded: 0, modeCounts: {}, byKind: {} },
      },
      selfPlay: { ...base.selfPlay, fallbacks: 10, fallbackRate: 0.1, noStateFallbacks: 2, degraded: 0, modeCounts: { hard: 80, fallback: 10 } },
      perf: { ...base.perf, loadSystemMs: 12.5 },
    };
    const rows = diffBaselines(base, next);
    const byName = new Map(rows.map((r) => [r.metric, r]));
    expect(byName.get('bb.passRate')).toMatchObject({ unit: 'percent', base: null, next: 60, delta: null });
    expect(byName.get('selfPlay.fallbackRate')?.unit).toBe('percent');
    // 用两份都带同类指标的快照验证 delta 方向与符号
    const base2: BaselineSnapshot = { ...next, bridgeBidder: next.bridgeBidder ? { ...next.bridgeBidder, pass: 50, passRate: 0.5 } : null };
    const rows2 = diffBaselines(base2, next);
    const passRate = rows2.find((r) => r.metric === 'bb.passRate');
    expect(passRate?.delta).toBe(10);

    const flat = flattenBaseline(next);
    expect(flat.some((r) => r.metric === 'bb.allConventions.passRate' && r.value === 65)).toBe(true);
    const text = renderDiff(rows2);
    expect(text).toContain('bb.passRate');
    expect(text).toContain('+10%');
  });
});
