import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_SYSTEMS, loadSystem, validateSystem, type SystemDoc } from '../src';
import { buildTwoOverOneGf } from '../scripts/build-2-1gf';

/**
 * 需求对应：D22（体系校验）、D33（规则质量）；设计 08 §7 生成器入库与幂等性。
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.resolve(here, '../systems/two-over-one-gf.json');

describe('2/1GF generator (D22/D33)', () => {
  const committed = JSON.parse(fs.readFileSync(FILE, 'utf8'));

  it('is idempotent: generating from the committed doc yields the same doc', () => {
    const once = buildTwoOverOneGf(committed);
    const twice = buildTwoOverOneGf(once);
    expect(JSON.stringify(once)).toBe(JSON.stringify(twice));
    expect(JSON.stringify(once)).toBe(JSON.stringify(committed));
    expect(once.version).toBe(44);
  });

  it('generated system passes validateSystem with zero errors', () => {
    const out = buildTwoOverOneGf(committed) as SystemDoc;
    const report = validateSystem(out);
    expect(report.errors.map((e) => `${e.code}:${e.message}`)).toEqual([]);
    expect(report.stats.states).toBeGreaterThan(190);
  });

  it('generated doc is the builtin system and loads (v44)', () => {
    expect(BUILTIN_SYSTEMS[0]!.version).toBe(44);
    expect(() => loadSystem(BUILTIN_SYSTEMS[0]!)).not.toThrow();
  });

  it('弱二 2NT 问叫挂 Ogust 约定，逼叫性 1NT 后再叫不含 Pass（D8/D31）', () => {
    const doc = BUILTIN_SYSTEMS[0]!;
    const resp2h = doc.trees[0]!.states.find((s) => s.id === 'resp_2h');
    expect(resp2h?.rules.find((r) => r.id === 'r_2h_2nt_ogust')?.convention).toBe('ogust');
    const rebid = doc.trees[0]!.states.find((s) => s.id === 'rebid_1h_1nt');
    expect(rebid?.rules.some((r) => r.call === 'P')).toBe(false);
  });

  it('standard 2/1 responses require and show 13+ (D4/D31)', () => {
    const sys = loadSystem(BUILTIN_SYSTEMS[0]!);
    for (const id of ['r_1d_2c', 'r_1d_2h', 'r_1d_2s', 'r_1h_2c', 'r_1h_2d', 'r_1s_2c', 'r_1s_2d', 'r_1s_2h', 'r_1c_2d', 'r_1c_2h', 'r_1c_2s']) {
      const rule = sys.rulesById.get(id)?.rule;
      expect(rule, id).toBeTruthy();
      expect(JSON.stringify(rule!.requires), id).toMatch(/"min":13/);
      expect(JSON.stringify(rule!.shows), id).toMatch(/"min":13/);
      expect(JSON.stringify(rule!.requires), id).not.toMatch(/"kind":"hcp","min":12/);
    }
  });

  it('one-level openings require and show 12+ (D4/D31)', () => {
    const sys = loadSystem(BUILTIN_SYSTEMS[0]!);
    for (const id of ['r_open_1c', 'r_open_1d', 'r_open_1h', 'r_open_1s', 'r_open_1h_longer', 'r_open_1d_4432']) {
      const rule = sys.rulesById.get(id)?.rule;
      expect(rule, id).toBeTruthy();
      expect(JSON.stringify(rule!.requires), id).toMatch(/"min":12/);
      expect(JSON.stringify(rule!.requires), id).not.toMatch(/"kind":"hcp","min":11/);
    }
    for (const id of ['r_open_1c', 'r_open_1d', 'r_open_1h', 'r_open_1s']) {
      const rule = sys.rulesById.get(id)!.rule;
      expect(JSON.stringify(rule.shows), id).toMatch(/"min":12/);
      expect(JSON.stringify(rule.shows), id).not.toMatch(/"min":11/);
      expect(rule.explain ?? '', id).toMatch(/12/);
      expect(rule.explain ?? '', id).not.toMatch(/11-21/);
    }
    const pass = sys.rulesById.get('r_open_pass')!.rule;
    expect(JSON.stringify(pass.requires)).toMatch(/"max":11/);
    expect(JSON.stringify(pass.shows)).toMatch(/"max":11/);
  });
});
