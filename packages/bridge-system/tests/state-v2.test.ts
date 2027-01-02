import { describe, expect, it } from 'vitest';
import { AmbiguousContextError, compilePattern, loadSystem, normalizeSystemDoc, resolveContext } from '../src';
import type { Call, SystemDoc } from '../src';

/**
 * 需求对应：D5 / D31-D33（规则引擎状态寻址与可解释）；设计 08 §3.2/§4 state v2。
 */
const doc = (states: unknown[], extra: Record<string, unknown> = {}): SystemDoc => normalizeSystemDoc({
  schemaVersion: 1, id: 't', name: 'T', version: 1,
  config: {},
  conventions: {},
  trees: [{ id: 'main', states }],
  ...extra,
});

const rule = (id: string, call: Call, extra: Record<string, unknown> = {}) => ({ id, call, priority: 10, explain: id, ...extra });

describe('state v2 addressing (D5/D31)', () => {
  it('prefers anchored state over suffix generic state; suffix only catches leftovers', () => {
    const sys = loadSystem(doc([
      { id: 'exact', pattern: '1S - P - ?', rules: [rule('r_exact', '2C')] },
      { id: 'suffix', pattern: '... - ?', priority: 1, rules: [rule('r_suffix', 'P')] },
    ]));
    expect(resolveContext(sys, ['1S', 'P'], 'N', 'S')!.state.id).toBe('exact');
    // 1C 开叫没有精确状态 → 后缀通用状态接住
    const fb = resolveContext(sys, ['1C', 'P'], 'N', 'S')!;
    expect(fb.state.id).toBe('suffix');
    expect(fb.trace?.statePriority).toBe(1);
  });

  it('filters states by state.when guards (facts v2) before ranking', () => {
    const sys = loadSystem(doc([
      { id: 'resp', pattern: '1S - P - ?', when: { my_role: 'responder' }, rules: [rule('r_resp', '2C')] },
      { id: 'suffix', pattern: '... - ?', rules: [rule('r_suf', 'P')] },
    ]));
    // 1S - P，S 是应叫人 → resp
    expect(resolveContext(sys, ['1S', 'P'], 'N', 'S')!.state.id).toBe('resp');
    // 1S - P，E 不是应叫人（是争叫方）→ 守卫不满足，落到后缀
    expect(resolveContext(sys, ['1S', 'P'], 'N', 'E')!.state.id).toBe('suffix');
  });

  it('uses state.priority to break ties between equally specific suffix states', () => {
    const mk = (priority: number) => loadSystem(doc([
      { id: 'any_last', pattern: '... - * - ?', priority, rules: [rule('r_any', 'P')] },
      { id: 'alt_last', pattern: '... - (1S|1H) - ?', priority: priority - 1, rules: [rule('r_alt', 'X')] },
    ]));
    expect(resolveContext(mk(2), ['1S'], 'N', 'E')!.state.id).toBe('any_last');
    expect(resolveContext(mk(2), ['2D'], 'N', 'E')!.state.id).toBe('any_last');
    // 静态校验会拦截重叠同优先级的后缀状态；这里手工注入绕过校验，验证运行时防线仍抛歧义
    const single = loadSystem(doc([
      { id: 'any_last', pattern: '... - * - ?', rules: [rule('r_any', 'P')] },
    ]));
    const extraState = {
      id: 'alt_last', treeId: 'main',
      state: { id: 'alt_last', pattern: '... - (1S|1H) - ?', rules: [rule('r_alt', 'X')] },
      compiled: [compilePattern('... - (1S|1H) - ?')!],
    };
    const tied = { ...single, states: [...single.states, extraState] };
    expect(() => resolveContext(tied, ['1S'], 'N', 'E')).toThrow(AmbiguousContextError);
  });

  it('exposes alternatives (all structurally+guard passing candidates, sorted)', () => {
    const sys = loadSystem(doc([
      { id: 'exact', pattern: '1S - P - ?', rules: [rule('r_exact', '2C')] },
      { id: 'suffix', pattern: '... - ?', priority: 1, rules: [rule('r_suffix', 'P')] },
    ]));
    const ctx = resolveContext(sys, ['1S', 'P'], 'N', 'S')!;
    expect(ctx.alternatives.map((s) => s.id)).toEqual(['exact', 'suffix']);
    expect(ctx.trace).toEqual({ patternSpecificity: expect.any(Number), statePriority: 0 });
  });

  it('rejects suffix state whose when uses an unknown fact key at load time', () => {
    const bad = doc([
      { id: 's', pattern: '... - ?', when: { nonsense_fact: true }, rules: [rule('r', 'P')] },
    ]);
    expect(() => loadSystem(bad)).toThrow();
  });
});
