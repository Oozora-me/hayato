import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import {
  BALANCED, SEMIBALANCED, Shape, evaluate, handView, matchShape, matches,
} from '../src';

/** 需求对应：D28/D36（发牌器对照 Redeal：shape T/J/Q/K、集合加减、balanced 预置 + 评估器补齐）。 */
describe('Redeal parity: shape algebra & evaluators (D28/D36)', () => {
  it('D36: top3 counts each A/K/Q once, consistently with SmartStack', () => {
    expect(matches({ kind: 'eval', name: 'top3', min: 3, max: 3 }, handView(parseHand('AK32.Q32.432.432')))).toBe(true);
  });
  it('supports T/J/Q/K as 10/11/12/13 in shape patterns', () => {
    expect(matchShape('Txxx', [10, 2, 1, 0])).toBe(true);
    expect(matchShape('Kxxx', [13, 0, 0, 0])).toBe(true);
    expect(matchShape('(54)xx', [5, 4, 2, 2])).toBe(true);
    expect(matchShape('(54)xx', [4, 5, 2, 2])).toBe(true);
    expect(matchShape('(54)xx', [5, 2, 4, 2])).toBe(false);
    expect(matchShape('T(J)x*', [10, 11, 1, 1])).toBe(true);
  });

  it('[D28] Shape 并集/差集与 Redeal 语义一致：balanced / semibalanced / (54)xx - (54)(40)', () => {
    const balanced = Shape.from('(4333)').add(Shape.from('(4432)')).add(Shape.from('(5332)'));
    expect(balanced.contains([4, 3, 3, 3])).toBe(true);
    expect(balanced.contains([4, 4, 3, 2])).toBe(true);
    expect(balanced.contains([5, 3, 3, 2])).toBe(true);
    expect(balanced.contains([5, 4, 2, 2])).toBe(false);
    expect(BALANCED.contains([3, 4, 3, 3])).toBe(true);
    expect(SEMIBALANCED.contains([5, 4, 2, 2])).toBe(true);
    expect(SEMIBALANCED.contains([6, 3, 2, 2])).toBe(true);
    expect(SEMIBALANCED.contains([6, 4, 2, 1])).toBe(false);

    const fiveFour = Shape.from('(54)xx').sub(Shape.from('(54)(40)'));
    expect(fiveFour.contains([5, 4, 2, 2])).toBe(true);
    expect(fiveFour.contains([5, 4, 4, 0])).toBe(false);
    expect(fiveFour.contains([5, 4, 0, 4])).toBe(false);
    expect(matchShape('(4333)+(4432)+(5332)', [4, 4, 2, 3])).toBe(true);
    expect(matchShape('(54)xx-(54)(40)', [5, 4, 3, 1])).toBe(true);
    expect(matchShape('(54)xx-(54)(40)', [5, 4, 4, 0])).toBe(false);
  });

  it('[D28] 约束 C.balanced / C.shapeSet 与代数表达式可求值', () => {
    const view = handView(parseHand('KQ32.AJ3.KQ2.Q95'));
    expect(matches({ kind: 'shape', pattern: '(4333)+(4432)+(5332)' }, view)).toBe(true);
    expect(matches({ kind: 'shape', pattern: 'balanced' }, view)).toBe(true);
    expect(matches({ kind: 'shape', pattern: 'semibalanced' }, view)).toBe(true);
  });

  it('evaluators: stoppers / semiBalanced / suitQuality', () => {
    const hand = parseHand('AK32.QJ2.T98.32');
    const view = handView(hand, 'N');
    const ev = (name: string, args?: Record<string, string>, min = 1, max = 1) => evaluate({ kind: 'eval', name, args, min, max }, view).ok;
    // AK32 黑桃有挡张；方块 T98 无 A/Kx/Qxx
    expect(ev('stoppers', { suit: 'S' })).toBe(true);
    expect(ev('stoppers', { suit: 'D' })).toBe(false);
    expect(ev('semiBalanced')).toBe(true);
    expect(ev('semiBalanced', undefined, 0, 0)).toBe(false);
    // suitQuality 最佳套：S AK32 -> A3+K2=5；H QJ2 -> Q1+J0.5=1.5
    const res = evaluate({ kind: 'eval', name: 'suitQuality', min: 5, max: 5 }, view);
    expect(res.ok).toBe(true);
  });
});
