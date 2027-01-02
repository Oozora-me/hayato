import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SYSTEMS, AmbiguousContextError, SystemLoadError, compilePattern, computeCallFacts,
  configDigest, evaluateWhen, exportYaml, importYaml, loadSystem, normalizeSystemDoc,
  patchSystemOverrides, patternSignature, resolveContext, stateKeyOf, validateSystem, matchSpecificity,
} from '../src';
import type { SystemDoc } from '../src';


const baseDoc = (overrides: Partial<SystemDoc> = {}): SystemDoc => normalizeSystemDoc({
  schemaVersion: 1, id: 'test', name: 'Test', version: 1,
  config: { flag: true },
  conventions: { stayman: { name: 'Stayman', enabled: true } },
  trees: [{ id: 't', states: [{ id: 'st', pattern: '?', rules: [{ id: 'r', priority: 10, requires: { kind: 'hcp', min: 12, max: 21 }, call: '1S', alert: { required: true, text: 'x' }, explain: '1S' }] }] }],
  ...overrides,
});

describe('pattern compile & match', () => {
  const mk = (p: string) => {
    const cp = compilePattern(p);
    expect(cp).not.toBeNull();
    return cp!;
  };
  it('matches anchored suffix and wildcard patterns', () => {
    expect(matchSpecificity(mk('?'), [])).toBe(1000);
    expect(matchSpecificity(mk('1NT - ?'), ['1NT'])).not.toBeNull();
    expect(matchSpecificity(mk('1NT - P - ?'), ['1NT', 'P'])).not.toBeNull();
    expect(matchSpecificity(mk('1NT - P - ?'), ['1NT'])).toBeNull();
    expect(matchSpecificity(mk('... - 1NT - ?'), ['1S', 'P', '1NT'])).not.toBeNull();
    expect(matchSpecificity(mk('1(C|D) - P - 1(H|S) - P - ?'), ['1D', 'P', '1S', 'P'])).not.toBeNull();
    expect(matchSpecificity(mk('1(H|S) - ?'), ['1H'])).not.toBeNull();
    expect(matchSpecificity(mk('1S - * - ?'), ['1S', 'X'])).not.toBeNull();
    expect(matchSpecificity(mk('bid<2H - ?'), ['1S'])).not.toBeNull();
    expect(matchSpecificity(mk('bid<2H - ?'), ['2S'])).toBeNull();
    expect(compilePattern('1NT')).toBeNull();
    expect(compilePattern('1NT - P - 2C - P')).toBeNull();
    expect(compilePattern('... - 1NT - ... - ?')).toBeNull();
  });

  it('ranks specificity: anchored > suffix, literal > alternation', () => {
    const specific = matchSpecificity(mk('1NT - ?'), ['1NT'])!;
    const suffix = matchSpecificity(mk('... - 1NT - ?'), ['1NT'])!;
    const alt = matchSpecificity(mk('1(NT|S) - ?'), ['1NT'])!;
    expect(specific).toBeGreaterThan(suffix);
    expect(specific).toBeGreaterThan(alt);
    expect(patternSignature(mk('1(H|S) - ?'))).toBe(patternSignature(mk('1(S|H) - ?')));
  });
});

describe('facts & when', () => {
  const loaded = loadSystem(BUILTIN_SYSTEMS[0]!);

  it('derives roles and facts from auction', () => {
    const f1 = computeCallFacts({ auction: [], dealer: 'N', seat: 'N', system: loaded });
    expect(f1.my_role).toBe('opener');
    expect(f1.unbid_suits).toEqual(['S', 'H', 'D', 'C']);
    const f2 = computeCallFacts({ auction: ['1S', 'P'], dealer: 'N', seat: 'S', system: loaded });
    expect(f2.my_role).toBe('responder');
    expect(f2.partner_bid).toBe(true);
    expect(f2.partner_suit).toBe('S');
    expect(f2.partner_passed).toBe(false);
    expect(f2.last_call_by).toBe('opponent');
    expect(f2.unbid_suits).toEqual(['H', 'D', 'C']);
    const f3 = computeCallFacts({ auction: ['1S', '2C'], dealer: 'N', seat: 'N', system: loaded });
    expect(f3.my_role).toBe('rebidder');
    expect(f3.partner_role).toBe('responder');
    const f4 = computeCallFacts({ auction: ['1S'], dealer: 'N', seat: 'E', system: loaded });
    expect(f4.my_role).toBe('overcaller');
    expect(f4.opponent_bid).toBe(true);
    const f5 = computeCallFacts({ auction: ['P', 'P', '1NT'], dealer: 'N', seat: 'E', system: loaded });
    expect(f5.passed_hand).toBe(true);
    expect(f5.my_role).toBe('overcaller');
  });

  it('evaluates array-form facts (partner_last_call 可多个值) and all/any/not', () => {
    const loaded = loadSystem(BUILTIN_SYSTEMS[0]!);
    const facts = computeCallFacts({ auction: ['1D', 'P', '2C', 'P'], dealer: 'N', seat: 'N', system: loaded });
    expect(facts.partner_last_call).toBe('2C');
    expect(evaluateWhen({ partner_last_call: ['2C', '2H'] }, facts).ok).toBe(true);
    expect(evaluateWhen({ partner_last_call: ['2H'] }, facts).ok).toBe(false);
    expect(evaluateWhen({ all: [{ partner_last_call: '2C' }, { my_role: 'rebidder' }] }, facts).ok).toBe(true);
    expect(evaluateWhen({ not: { partner_last_call: '2H' } }, facts).ok).toBe(true);
    expect(evaluateWhen({ any: [{ partner_last_call: '2H' }, { partner_last_call: '2C' }] }, facts).ok).toBe(true);
  });

  it('evaluates when clauses with reasons', () => {
    const facts = computeCallFacts({ auction: ['1S'], dealer: 'N', seat: 'E', system: loaded });
    expect(evaluateWhen({ my_role: 'overcaller' }, facts).ok).toBe(true);
    const bad = evaluateWhen({ my_role: 'responder' }, facts);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toContain('角色');
    const opts = { isConventionEnabled: (id: string) => id === 'stayman', config: { flag: true } };
    expect(evaluateWhen({ convention_enabled: 'stayman' }, facts, opts).ok).toBe(true);
    expect(evaluateWhen({ convention_enabled: 'weak_two' }, facts, opts).ok).toBe(false);
    expect(evaluateWhen({ convention_disabled: 'weak_two' }, facts, opts).ok).toBe(true);
    expect(evaluateWhen({ config: { flag: true } }, facts, opts).ok).toBe(true);
    expect(evaluateWhen({ config: { flag: false } }, facts, opts).ok).toBe(false);
    expect(evaluateWhen({ unbid_suits: ['H'] }, facts).ok).toBe(true);
    expect(evaluateWhen({ any: [{ my_role: 'responder' }, { my_role: 'overcaller' }] }, facts).ok).toBe(true);
    expect(evaluateWhen({ not: { my_role: 'opener' } }, facts).ok).toBe(true);
  });
});

describe('validate / load / resolve', () => {
  it('accepts builtin systems with zero errors', () => {
    for (const doc of BUILTIN_SYSTEMS) {
      const report = validateSystem(doc);
      expect(report.errors).toEqual([]);
      expect(report.ok).toBe(true);
    }
  });

  it('reports structural issues', () => {
    const bad = baseDoc({
      trees: [{ id: 't', states: [
        { id: 'st', pattern: '?', rules: [
          { id: 'r1', priority: 1, call: '1S' },
          { id: 'r2', priority: 1, call: '1H' },
        ] },
        { id: 'st2', pattern: '1NT', rules: [] },
      ] }],
    });
    const report = validateSystem(bad);
    expect(report.ok).toBe(false);
    const codes = report.errors.map((e) => e.code);
    expect(codes).toContain('CONFLICTING_RULES');
    expect(codes).toContain('PATTERN_NOT_TERMINATED');
    expect(report.warnings.map((w) => w.code)).toContain('EMPTY_STATE');
  });

  it('reports missing alert, unknown convention, dangling child, invalid constraint', () => {
    const bad = baseDoc({
      trees: [{ id: 't', states: [{ id: 'st', pattern: '?', rules: [
        { id: 'r1', priority: 10, call: '2C', convention: 'stayman', explain: 'x', children: ['nope'] },
        { id: 'r2', priority: 9, call: '1S', requires: { kind: 'hcp', min: 30, max: 10 }, convention: 'missing_conv', alert: { required: true, text: 't' }, explain: 'x' },
      ] }] }],
    });
    const codes = validateSystem(bad).errors.map((e) => e.code);
    expect(codes).toContain('MISSING_ALERT');
    expect(codes).toContain('UNKNOWN_CONVENTION');
    expect(codes).toContain('DANGLING_CHILD');
    expect(codes).toContain('INVALID_CONSTRAINT');
  });

  it('loads builtin, resolves contexts and applies overrides', () => {
    const loaded = loadSystem(BUILTIN_SYSTEMS[0]!);
    const ctx = resolveContext(loaded, ['1S', 'P'], 'N', 'S');
    expect(ctx?.state.id).toBe('resp_1s');
    expect(ctx?.facts.my_role).toBe('responder');
    expect(resolveContext(loaded, ['1NT', 'P', '2C', 'P'], 'N', 'N')?.state.id).toBe('st_1nt_stayman_reply');
    expect(resolveContext(loaded, ['1S', '2C'], 'N', 'S')?.state.id).toBe('comp_1s_2c');
    // D31: free bids after interference are not uncontested game-forcing 2/1.
    expect(resolveContext(loaded, ['1S', '2C', '2D', '2H', '2S', '3C'], 'N', 'S')?.facts.game_force_active).toBe(false);
    expect(resolveContext(loaded, ['1S', 'P', '2D', 'P', '2S', 'P'], 'N', 'S')?.facts.game_force_active).toBe(true);
    expect(resolveContext(loaded, ['1H', 'P', '1S', 'P', '2NT', 'P'], 'N', 'S')?.facts.game_force_active).toBe(false);
    expect(resolveContext(loaded, ['P', 'P', 'P'], 'N', 'S')?.state.id).toBe('st_opening');
    expect(resolveContext(loaded, ['1S'], 'N', 'E')?.state.id).toBe('overcall_1s');
    expect(resolveContext(loaded, ['1NT'], 'N', 'E')?.state.id).toBe('st_1nt_overcall');

    const overridden = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: patchSystemOverrides(undefined, { conventions: { stayman: false } }) });
    expect(overridden.isConventionEnabled('stayman')).toBe(false);
    expect(overridden.configDigest).not.toBe(loaded.configDigest);
    expect(() => loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { config: { nope: true } } })).toThrowError(/未知配置项/);
  });

  it('detects ambiguous contexts', () => {
    const doc = baseDoc({
      trees: [{ id: 't', states: [
        { id: 'a', pattern: '1NT - ?', rules: [{ id: 'ra', priority: 1, call: 'P', explain: 'x' }] },
        { id: 'b', pattern: '1NT - * - ?', rules: [{ id: 'rb', priority: 1, call: 'P', explain: 'x' }] },
      ] }],
    });
    const loaded = loadSystem(doc);
    // b 通配少一个字面量 token，特异性低于 a；构造真正同分：两个相同编译 pattern 由校验拦截，运行时手工构造场景
    expect(resolveContext(loaded, ['1NT'], 'N', 'S')?.state.id).toBe('a');
    const doc2 = baseDoc({
      trees: [{ id: 't', states: [
        { id: 'a', pattern: '1(H|S) - ?', rules: [{ id: 'ra', priority: 1, call: 'P', explain: 'x' }] },
        { id: 'b', pattern: '1(S|H) - ?', rules: [{ id: 'rb', priority: 1, call: 'P', explain: 'x' }] },
      ] }],
    });
    expect(validateSystem(doc2).errors.map((e) => e.code)).toContain('DUPLICATE_COMPILED_PATTERN');
    void AmbiguousContextError;
  });

  it('rejects load when validation has errors', () => {
    const bad = baseDoc({ trees: [{ id: 't', states: [{ id: 'st', pattern: '1NT', rules: [] }] }] });
    expect(() => loadSystem(bad)).toThrowError(SystemLoadError);
  });

  it('computes stable stateKey and digests', () => {
    expect(stateKeyOf(['1S'], 'N')).toBe('N|-|-|N:1S');
    const k = stateKeyOf(['1S', 'P'], 'N', { vulnerability: 'None', configDigest: 'abc' });
    expect(k).toBe('N|None|abc|N:1S E:P');
    expect(stateKeyOf(['P', '1S'], 'N')).not.toBe(stateKeyOf(['1S'], 'N'));
    const d1 = configDigest({ a: 1, b: true }, { c: { name: 'c', enabled: true } });
    const d2 = configDigest({ b: true, a: 1 }, { c: { name: 'c', enabled: true } });
    expect(d1).toBe(d2);
    expect(d1).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('yaml/json roundtrip', () => {
  it('round-trips builtin through YAML and JSON', () => {
    const doc = BUILTIN_SYSTEMS[0]!;
    const yaml = exportYaml(doc);
    const back = importYaml(yaml);
    expect(back).toEqual(normalizeSystemDoc(doc));
    const shorthand = importYaml(`id: short\nname: Short\nstates:\n  - id: s1\n    pattern: "?"\n    rules:\n      - id: r1\n        priority: 1\n        call: "P"\n        explain: "x"\n`);
    expect(shorthand.trees[0]?.id).toBe('main');
    expect(shorthand.trees[0]?.states[0]?.id).toBe('s1');
  });
});

