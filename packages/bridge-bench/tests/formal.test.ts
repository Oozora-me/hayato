import { describe, expect, it } from 'vitest';
import { normalizeSystemDoc } from '@hayato/bridge-system';
import { analyzeRuleForest } from '../src/formal';

/**
 * 需求对应：D22/D32（形式化验证 L1：冲突/不可满足/缺口反例）；设计 11 §2。
 */
const docOf = (states: unknown[]) => normalizeSystemDoc({
  schemaVersion: 1, id: 'f', name: 'Formal', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states }],
});
const rule = (id: string, call: string, requires: any, priority = 10) => ({ id, call, requires, priority, explain: id });

describe('formal L1 (Z3 rule analysis) (D22/D32)', () => {
  it('finds overlapping same-priority different-call rules with a counterexample hand', async () => {
    const doc = docOf([{ id: 's', pattern: '?', rules: [
      rule('r1', '1S', { kind: 'hcp', min: 15, max: 17 }),
      rule('r2', '1NT', { kind: 'hcp', min: 16, max: 18 }),
    ] }]);
    const rep = await analyzeRuleForest(doc);
    const conflicts = rep.issues.filter((i) => i.code === 'RULE_CONFLICT');
    expect(conflicts.length).toBe(1);
    expect(conflicts[0]!.ruleIds?.sort()).toEqual(['r1', 'r2']);
    expect(conflicts[0]!.exampleHand).toMatch(/^([AKQJT2-9-]+\.){3}[AKQJT2-9-]+$/);
    const hand = conflicts[0]!.exampleHand!;
    const cards = hand.split('.').reduce((n, s) => n + (s === '-' ? 0 : s.length), 0);
    expect(cards).toBe(13);
  });

  it('does not report conflicts for disjoint ranges', async () => {
    const doc = docOf([{ id: 's', pattern: '?', rules: [
      rule('r1', '1S', { kind: 'hcp', min: 15, max: 17 }),
      rule('r2', '1NT', { kind: 'hcp', min: 18, max: 20 }),
    ] }]);
    const rep = await analyzeRuleForest(doc);
    expect(rep.issues.filter((i) => i.code === 'RULE_CONFLICT')).toEqual([]);
  });

  it('reports unsatisfiable rules and skips unsupported constraint kinds conservatively', async () => {
    const doc = docOf([{ id: 's', pattern: '?', rules: [
      rule('r_bad', 'P', { kind: 'and', of: [{ kind: 'suitLength', suit: 'S', min: 7 }, { kind: 'suitLength', suit: 'S', max: 5 }] }),
      rule('r_eval', '1S', { kind: 'eval', name: 'ltc', max: 5 }),
      rule('r_ok', '1NT', { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'shape', pattern: '(4333)' }] }),
    ] }]);
    const rep = await analyzeRuleForest(doc);
    expect(rep.issues.filter((i) => i.code === 'RULE_UNSAT').map((i) => i.ruleId)).toEqual(['r_bad']);
    expect(rep.issues.some((i) => i.code === 'SKIPPED' && i.ruleId === 'r_eval')).toBe(true);
    expect(rep.skippedRules).toBe(1);
  });

  it('finds exhaustive-state coverage gaps with a counterexample hand', async () => {
    const doc = docOf([{ id: 's', pattern: '?', coverage: 'exhaustive', rules: [
      rule('r1', '1S', { kind: 'hcp', min: 12, max: 37 }),
    ] }]);
    const rep = await analyzeRuleForest(doc);
    const gaps = rep.issues.filter((i) => i.code === 'STATE_GAP');
    expect(gaps.length).toBe(1);
    expect(gaps[0]!.exampleHand).toBeTruthy();
  });

  it('skips unsupported rules without crashing (eval-only large state fast path)', async () => {
    const rules = Array.from({ length: 40 }, (_, i) => rule(`r_eval_${i}`, 'P', { kind: 'eval', name: 'ltc', max: 5 + i }));
    const rep = await analyzeRuleForest(docOf([{ id: 'big', pattern: '?', rules }]));
    expect(rep.checkedStates).toBe(1);
    expect(rep.checkedRules).toBe(0);
    expect(rep.skippedRules).toBe(40);
    expect(rep.issues.filter((i) => i.code === 'SKIPPED').length).toBe(40);
  });
});
