import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS } from '@hayato/bridge-system';
import { loadGoldenFiles, runGolden, runGoldenCase, type GoldenCase } from '../src/golden';

const goldenDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'golden');

describe('golden runner', () => {
  it('passes the builtin smoke corpus and reports uncovered rules', () => {
    const files = loadGoldenFiles(goldenDir);
    expect(files.length).toBeGreaterThan(0);
    const result = runGolden(BUILTIN_SYSTEMS, files);
    expect(result.failed).toBe(0);
    expect(result.passed).toBeGreaterThanOrEqual(6);
    expect(result.hitRuleIds).toContain('r_open_1nt');
    expect(result.hitRuleIds).toContain('r_nt_2c_stayman');
    expect(result.uncoveredRuleIds).toContain('r_open_2c_strong');
    expect(result.modeCounts.hard).toBeGreaterThan(0);
    expect(result.modeCounts.fallback ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('reports precise failure diffs for tampered expectations', () => {
    const file = loadGoldenFiles(goldenDir)[0]!;
    const base = file.data.cases[0]!;
    const doc = BUILTIN_SYSTEMS.find((d) => d.id === file.data.system);
    expect(doc).toBeDefined();
    const bad: GoldenCase = { ...base, id: 'tampered', expected: base.expected.map((s, i) => (i === 0 ? { ...s, call: '2C' as const } : s)) };
    const res = runGoldenCase(doc!, bad);
    expect(res.pass).toBe(false);
    expect(res.failure).toContain('第 1 步不符');
    expect(res.failure).toContain('叫品');

    const wrongRule: GoldenCase = { ...base, id: 'wrong-rule', expected: base.expected.map((s, i) => (i === 0 ? { ...s, ruleId: 'r_open_1s' } : s)) };
    const res2 = runGoldenCase(doc!, wrongRule);
    expect(res2.pass).toBe(false);
    expect(res2.failure).toContain('ruleId');

    const short: GoldenCase = { ...base, id: 'short', expected: base.expected.slice(0, 1) };
    const res3 = runGoldenCase(doc!, short);
    expect(res3.pass).toBe(false);
    expect(res3.failure).toContain('仍在继续');
  });
});
