import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS, normalizeSystemDoc, validateSystem } from '../src';
import type { SystemDoc } from '../src';

/**
 * 需求对应：D22（体系校验健壮）、D31-D33；设计 08 §6.1 validateSystem 新增检查。
 */
const mkDoc = (raw: Record<string, unknown>): SystemDoc => normalizeSystemDoc({
  schemaVersion: 1, id: 't', name: 'T', version: 1,
  config: {},
  ...raw,
});

const base = (states: unknown[], extra: Record<string, unknown> = {}) => mkDoc({
  trees: [{ id: 'main', states }],
  ...extra,
});

const rule = (id: string, extra: Record<string, unknown>) => ({ id, priority: 10, explain: id, ...extra });

describe('validateSystem v2 semantic checks (D22/D31)', () => {
  it('flags UNKNOWN_FACT_KEY in rule.when and state.when', () => {
    const doc = base([
      { id: 's1', pattern: '1S - P - ?', rules: [rule('r1', { call: '2C', when: { made_up_key: 1 } })] },
      { id: 's2', pattern: '1H - P - ?', when: { another_bogus: true }, rules: [rule('r2', { call: '2C' })] },
    ]);
    const report = validateSystem(doc);
    const unk = report.errors.filter((e) => e.code === 'UNKNOWN_FACT_KEY');
    expect(unk.map((e) => e.message).join('\n')).toContain('made_up_key');
    expect(unk.map((e) => e.message).join('\n')).toContain('another_bogus');
  });

  it('accepts facts v2 keys in when', () => {
    const doc = base([
      { id: 's1', pattern: '... - ?', rules: [rule('r1', { call: 'P', when: { my_suit: 'S', phase: 'rebid', partner_opened: true, opp_high_level: 0 } })] },
    ]);
    expect(validateSystem(doc).errors).toEqual([]);
  });

  it('flags ACTION_INVALID when both/neither call and action, or malformed action', () => {
    const raw = (rule: unknown) => ({
      schemaVersion: 1, id: 't', name: 'T', version: 1, config: {}, conventions: {},
      trees: [{ id: 'm', states: [{ id: 's', pattern: '?', rules: [{ id: 'r', priority: 1, explain: 'x', ...(rule as object) }] }] }],
    }) as unknown as SystemDoc;
    expect(validateSystem(raw({})).errors.some((e) => e.code === 'ACTION_INVALID')).toBe(true);
    expect(validateSystem(raw({ call: 'P', action: { kind: 'cue' } })).errors.some((e) => e.code === 'ACTION_INVALID')).toBe(true);
    expect(validateSystem(raw({ action: { kind: 'bid', suit: 'ZZ' } })).errors.some((e) => e.code === 'ACTION_INVALID')).toBe(true);
    expect(validateSystem(raw({ action: { kind: 'cheapest', minLevel: 9 } })).errors.some((e) => e.code === 'ACTION_INVALID')).toBe(true);
  });

  it('rejects action rules with children (ACTION_CHILDREN_UNSUPPORTED)', () => {
    const doc = base([
      { id: 's1', pattern: '1S - P - ?', rules: [rule('r1', { action: { kind: 'raise', target: 'partner_suit' }, children: ['s2'] })] },
      { id: 's2', pattern: '1S - P - 2S - ?', rules: [rule('r2', { call: 'P' })] },
    ]);
    expect(validateSystem(doc).errors.some((e) => e.code === 'ACTION_CHILDREN_UNSUPPORTED')).toBe(true);
  });

  it('enforces CONVENTION_NO_ALTERNATIVE unless fallback:none or natural alternative exists', () => {
    const raw = (convs: Record<string, unknown>, rules: unknown[]) => normalizeSystemDoc({
      schemaVersion: 1, id: 't', name: 'T', version: 1, config: {}, conventions: convs,
      trees: [{ id: 'm', states: [{ id: 's', pattern: '1NT - P - ?', rules }] }],
    }) as SystemDoc;
    const convRule = rule('r_stay', { call: '2C', convention: 'stayman', alert: { required: true, text: 'Stayman' } });
    const bad = validateSystem(raw({ stayman: { name: 'Stayman', enabled: true } }, [convRule]));
    expect(bad.errors.some((e) => e.code === 'CONVENTION_NO_ALTERNATIVE')).toBe(true);

    const none = validateSystem(raw({ stayman: { name: 'Stayman', enabled: true, fallback: 'none' } }, [convRule]));
    expect(none.errors.some((e) => e.code === 'CONVENTION_NO_ALTERNATIVE')).toBe(false);

    const natural = validateSystem(raw({ stayman: { name: 'Stayman', enabled: true } }, [
      convRule, rule('r_nat', { call: '2C', when: { convention_disabled: 'stayman' }, explain: '自然 2C' }),
    ]));
    expect(natural.errors.some((e) => e.code === 'CONVENTION_NO_ALTERNATIVE')).toBe(false);
  });

  it('detects POTENTIAL_STATE_AMBIGUITY for overlapping suffix states with same priority', () => {
    const tied = base([
      { id: 's1', pattern: '... - * - ?', rules: [rule('r1', { call: 'P' })] },
      { id: 's2', pattern: '... - (1S|1H) - ?', rules: [rule('r2', { call: 'X' })] },
    ]);
    expect(validateSystem(tied).errors.some((e) => e.code === 'POTENTIAL_STATE_AMBIGUITY')).toBe(true);
    const split = base([
      { id: 's1', pattern: '... - * - ?', priority: 1, rules: [rule('r1', { call: 'P' })] },
      { id: 's2', pattern: '... - (1S|1H) - ?', rules: [rule('r2', { call: 'X' })] },
    ]);
    expect(validateSystem(split).errors.some((e) => e.code === 'POTENTIAL_STATE_AMBIGUITY')).toBe(false);
    // 不同字面量的 anchored 状态（1C-P-? vs 1D-P-?）特异度相同但不可能重叠，不应误报
    const anchored = base([
      { id: 'a', pattern: '1C - P - ?', rules: [rule('ra', { call: 'P' })] },
      { id: 'b', pattern: '1D - P - ?', rules: [rule('rb', { call: 'P' })] },
    ]);
    expect(validateSystem(anchored).errors.some((e) => e.code === 'POTENTIAL_STATE_AMBIGUITY')).toBe(false);
  });

  it('D22: 子状态 pattern 含或分支时，任一展开能接上就不报跳转警告', () => {
    const ok = base([
      { id: 'parent', pattern: '1S - P - ?', rules: [rule('r2d', { call: '2D', children: ['child'] })] },
      { id: 'child', pattern: '1S - P - (2C|2D|2H) - P - ?', rules: [rule('rp', { call: 'P' })] },
    ]);
    expect(validateSystem(ok).warnings.filter((w) => w.code === 'CHILD_PATTERN_MISMATCH')).toEqual([]);
    const bad = base([
      { id: 'parent', pattern: '1S - P - ?', rules: [rule('r2d', { call: '2D', children: ['child'] })] },
      { id: 'child', pattern: '1H - P - 2D - P - ?', rules: [rule('rp', { call: 'P' })] },
    ]);
    expect(validateSystem(bad).warnings.some((w) => w.code === 'CHILD_PATTERN_MISMATCH')).toBe(true);
  });

  it('D22: 内置 2/1 的复用局面不再被误报为跳转不匹配', () => {
    const report = validateSystem(BUILTIN_SYSTEMS[0]!);
    expect(report.warnings.filter((w) => w.code === 'CHILD_PATTERN_MISMATCH')).toEqual([]);
    expect(report.warnings).toEqual([]);
  });
});
