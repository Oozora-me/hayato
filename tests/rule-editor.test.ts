import { expect, it } from 'vitest';
import { BUILTIN_SYSTEMS, validateSystem } from '@hayato/bridge-system';
import { changeRule, trial } from '@/components/systems/rule-model';

const doc = BUILTIN_SYSTEMS[0]!;
const opening = doc.trees[0]!.states[0]!;
const nt = opening.rules.find(r => r.id === 'r_open_1nt')!;

it('D9 草稿试叫用真实裁决，编辑不修改原有手牌要求或同伴读法', () => {
  const hand = 'AQJ52.KJ4.QT9.K7';
  expect(trial(doc, hand, '').call).toBe('1NT');
  const draft = changeRule(doc, opening, nt, { ...nt, requires: { kind: 'hcp', min: 17, max: 17 } });
  expect(trial(draft, hand, '').call).toBe('1S');
  expect(trial(doc, hand, '').call).toBe('1NT');
  expect(draft.trees[0]!.states[0]!.rules.find(r => r.id === nt.id)?.shows).toEqual(nt.shows);
  expect(() => trial(doc, 'AK...', '')).toThrow(/13/);
  expect(() => trial(doc, hand, '1S 1H')).toThrow();
  expect(() => trial(doc, hand, 'P P P P')).toThrow();
});

it('D9/D28 共享模板增删改、Shape 与练习一致，非法约束阻止保存', () => {
  const state = doc.sharedTrees.nt_response!.states[0]!;
  const rule = state.rules[0]!;
  const draft = changeRule(doc, state, rule, { ...rule, requires: { kind: 'shape', pattern: 'balanced-(4333)' } });
  expect(validateSystem(draft).errors).toEqual([]);
  expect(draft.sharedTrees.nt_response!.states[0]!.rules[0]!.requires).toMatchObject({ pattern: 'balanced-(4333)' });
  expect(validateSystem(changeRule(doc, state, rule, { ...rule, requires: { kind: 'hcp', min: 20, max: 10 } })).ok).toBe(false);
  const added = changeRule(doc, state, null, { id: 'new_rule', priority: 500, call: 'P' });
  const next = added.sharedTrees.nt_response!.states[0]!;
  expect(next.rules).toHaveLength(state.rules.length + 1);
  expect(changeRule(added, next, next.rules.find(r => r.id === 'new_rule')!, null)).toEqual(doc);
});
