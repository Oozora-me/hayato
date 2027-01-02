import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem } from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge } from '../src';

/**
 * 需求对应：D4 / D5 / D31 / D33 / D34。
 * 叫牌决策必须先按体系含义解释已发生的叫品（同伴看不见手牌），
 * 不能因为 knowledge 为空就把 2/1、Jacoby、RKCB 当成未逼叫。
 */
describe('auction replay restores forcing and fit (D4/D5/D31/D33/D34)', () => {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);
  const ask = (auction: string[], seat: 'N' | 'E' | 'S' | 'W', hand: string, dealer: 'N' | 'E' | 'S' | 'W' = 'N') =>
    chooseBid({
      system, auction: auction as any, dealer, vulnerability: 'None',
      seat, hand: parseHand(hand), knowledge: emptyKnowledge(),
    });

  it('does not Pass a 2/1 game force just because knowledge started empty', () => {
    const d = ask(['1D', 'P', '1S', 'P', '2C', 'P', '2NT', 'P'], 'N', '3.AQ65.AQ95.A984');
    expect(d.call).not.toBe('P');
    expect(['3NT', '3C', '4C']).toContain(d.call);
  });

  it('does not Pass 2C-2D-2S when responder has three-card support', () => {
    const d = ask(['P', 'P', '2C', 'P', '2D', 'P', '2S', 'P'], 'N', 'T82.KJT.JT2.T652', 'N');
    expect(d.call).not.toBe('P');
    expect(['3S', '4S', '2NT', '3NT']).toContain(d.call);
  });

  it('places RKCB after 5D in the agreed heart suit, not diamonds', () => {
    const d = ask(
      ['P', 'P', '2C', 'P', '2D', 'P', '2H', 'P', '3H', 'P', '4NT', 'P', '5D', 'P'],
      'S',
      'AKQT2.KQ9764..KQ',
    );
    expect(['5H', '6H']).toContain(d.call);
    expect(d.call).not.toBe('6D');
  });

  it('answers RKCB after Jacoby when rkcb is enabled', () => {
    const all = Object.fromEntries(Object.keys(BUILTIN_SYSTEMS[0]!.conventions).map((k) => [k, true]));
    const sys = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: all } });
    const d = chooseBid({
      system: sys,
      auction: ['1S', 'P', '2NT', 'P', '3C', 'P', '4NT', 'P'] as any,
      dealer: 'N', vulnerability: 'None', seat: 'N',
      hand: parseHand('A9752.KQ64.K42.3'),
      knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('P');
    expect(['5C', '5D', '5H', '5S']).toContain(d.call);
  });

  it('treats partner 2/1 as 13+ even if the actual hand is weaker (partner cannot see cards)', () => {
    const d = ask(['1S', 'P', '2C', 'P'], 'N', 'AKJ52.Q32.K32.32');
    expect(d.call).not.toBe('P');
  });
});
