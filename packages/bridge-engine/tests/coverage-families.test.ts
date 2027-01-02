import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem, resolveContext } from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge } from '../src';

/**
 * 需求对应：D5 / D31 / D33 / D34。
 * 完整 2/1GF 必须覆盖竞争、阻击、1NT 争叫与弱二平衡等可达情境；
 * 弱牌 Pass 必须由体系规则给出，不能落到无状态 fallback。
 */
describe('2/1GF competitive coverage families (D5/D31/D33/D34)', () => {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);
  const weak = parseHand('J32.J32.J32.J432'); // 4 HCP, 3-3-3-4
  const ask = (auction: string[], seat: 'N' | 'E' | 'S' | 'W', hand = weak) =>
    chooseBid({
      system, auction: auction as any, dealer: 'N', vulnerability: 'None',
      seat, hand, knowledge: emptyKnowledge(),
    });

  it.each([
    ['1C 1S 2C 2S 3C', 'E', 'KQJ87.T8.942.K32'],
    ['1C 1S 2C 2S 3C 3S P', 'W', 'T52.AJ54.K32.832'],
    ['1D P 2C P 2D P 3NT', 'W', 'K52.AJ54.832.832'],
    ['1C P P 1D X P P 2D', 'N', 'AK7.QJ3.42.AK752'],
    ['1D 1H P P X', 'E', 'A82.KQJ84.T93.75'],
  ] as const)('D34: no automatic escalation after %s', (auction, seat, hand) => {
    expect(ask(auction.split(' '), seat, parseHand(hand)).call).toBe('P');
  });

  it('D34: support partner’s first overcall, compete with extra shape', () => {
    expect(ask(['1C', '1S', '2C'], 'W', parseHand('T52.AJ54.K32.832')).call).toBe('2S');
    expect(ask(['1C', '1S', '2C', '2S', '3C'], 'E', parseHand('AKJ876.T8.942.K2')).call).toBe('3S');
  });

  it.each([
    ['1D 1H', 'S', 'AJ742.97.Q42.Q76', '1S'],
    ['1C 1D', 'S', 'AQ742.KT873.2.76', '1S'],
    ['1D 2C', 'S', 'KQJ72.A97.42.876', '2S'],
    ['1D 1S 2S P', 'N', '72.AK74.KJ872.Q2', '3D'],
    ['1D 1S 2S P 3D P', 'S', 'AQ2.K3.AJ87.J852', '3NT'],
    ['1C 1D 1S P', 'N', '73.KQJ2.J42.AT85', '1NT'],
    ['1C 1D 1S P 1NT P', 'S', 'AKJ52.AQ872.83.4', '3H'],
    ['1C 1D 1S P 1NT P 3H P', 'N', '73.KQJ2.J42.AT85', '4H'],
    ['1H P 1S P 2NT P', 'S', 'KJ862.97.J42.Q85', '3S'],
    ['1H P 1S P 2NT P 3S P', 'N', 'AQ2.AKJ86.K2.Q85', '4S'],
    ['1S', 'E', 'KJ2.AK3.KJ762.95', '1NT'],
    ['1NT 2D X P', 'N', 'KJ2.QJ3.82.AKJ75', '3C'],
    ['2H X P', 'W', 'JT82.85.764.QJ84', '2S'],
    ['1NT 2C P', 'W', 'KQJ873.AJ874.2.8', '2S'],
    ['1S 2D P 2H P', 'E', 'K3.A82.AK762.862', '3H'],
    ['1NT P 2D P 2H P 2NT P', 'N', 'AJ2.AQ3.KJ72.Q95', '4H'],
    ['1NT P 2H P 3S P', 'S', 'AJ852.97.K742.85', '4S'],
    ['1D P 1S P 2H P', 'S', 'KJT82.A742.43.92', '3H'],
    ['1D P 1S P 2H P 3H P', 'N', 'Q2.AJ53.AKJ82.K3', '4H'],
    ['1S P P', 'W', '2.AKJ6.AQ32.K973', 'X'],
    ['1C 1NT P P', 'N', 'AJ52.Q62.QJ.KT72', 'P'],
    ['1D 1H 1S 2H', 'N', 'KJ82.72.AKQ63.A4', '4S'],
    ['1C 1H X 2H', 'N', 'KJ82.72.Q4.AKJ63', '3S'],
    ['1H 2C 3C P 3H P', 'S', 'A43.QJ8.AK2.8752', '4H'],
    ['1H 1S 2S 3S', 'N', '7.AKJ862.A93.J52', '4H'],
    ['1D 1NT P 2NT P', 'E', 'KQJ2.AK2.Q83.Q95', '3NT'],
    ['1C 1S 2S P', 'N', 'Q32.AJ72.82.KJ76', '3C'],
    ['1H 2D P 2S P 3S P', 'W', 'AJ852.Q2.83.KJ76', '4S'],
    ['1D 1H 1S 2H 2S P', 'S', 'AKJ82.72.83.KJ76', '4S'],
    ['1NT 2C X P', 'N', 'KQ82.KJ3.AQ2.J75', '2S'],
    ['1NT 2C X P 2S P', 'S', 'KJ82.Q973.843.A5', '4S'],
    ['1C P 1H P', 'N', 'K2.AQ82.J3.KQ862', '3H'],
    ['1D P 2C P', 'N', '82.7.AKQ52.AKJ85', '3C'],
    ['1D P 2C P 3C P', 'S', 'A2.KQ7.732.AKJ65', '4NT'],
    ['1C 1S 2C', 'W', 'K2.AK73.83.QJ752', 'P'],
    ['2D 2S', 'S', 'AKJ52.A82.2.KJ76', 'P'],
    ['1D', 'E', 'Q97543.KJ72.8.72', 'P'],
    ['1NT', 'E', 'K3.Q72.K62.Q8652', 'P'],
    ['2C P 2D P 2NT P 3D P 3H P 4H P', 'N', 'AK.KQ5.AKQ2.K742', 'P'],
    ['1S P 2NT P 3H P', 'S', 'A873.AK642.2.A85', '4NT'],
    ['1S 2D 2S P', 'N', 'AQJ82.K3.4.KJ854', '3S'],
    ['1C P 1H P', 'N', 'Q2.KQ82.73.AK862', '3H'],
    ['1C P 1NT P', 'N', 'KQ2.AJ2.K3.AJ862', '3NT'],
    ['2C P 2D P', 'N', 'KQ2.AJ.AKJ872.K2', '3D'],
    ['2C P 2D P', 'N', 'AKJT82.A2.KJ2.K2', '2S'],
    ['1C P P', 'W', 'AQJ2.AK62.K73.K2', 'X'],
    ['1D P P', 'W', 'AKJ2.AK62.K73.Q2', 'X'],
    ['1NT P 2C P 2D P', 'S', 'QJ83.Q742.9872.2', 'P'],
    ['1NT P 2C P 2S P', 'S', 'KJ82.Q973.843.K5', '3S'],
    ['1NT P 2C P 2S P 3S P', 'N', 'KQ82.KJ3.AQ2.J75', '4S'],
    ['1NT P 2C P 2D P 2NT P', 'N', 'KQ2.KJ3.AQ82.J75', '3NT'],
    ['2NT P 3D P 3H P', 'S', 'J2.KQ843.T32.875', '3NT'],
    ['2NT P 3H P 3S P', 'S', 'KJ8752.83.432.92', '4S'],
    ['1D P 1H P 3H P', 'S', 'K2.KJ82.Q32.8752', '4H'],
    ['1S P 2S P 3H P', 'S', 'K73.2.AJ72.J8752', '4S'],
    ['1H P 1S P', 'N', 'KJ82.AKJ762.3.A2', '4S'],
    ['1D P 1H P', 'N', 'Q2.AKJ8.AKJ73.62', '4H'],
    ['1S 2C 2S P', 'N', 'AKJ82.A2.AJ72.K3', '4S'],
    ['1C P 1H P 2NT P', 'S', 'Q872.KJ52.832.92', '3NT'],
    ['1S P 1NT', 'W', '52.KQJ873.42.A72', '2H'],
    ['1D 1S 2S P', 'N', '72.AT3.AKJ87.KQ2', '3D'],
    ['1C P 1S P 2NT P', 'S', 'AJ82.KQ2.Q83.J75', '4NT'],
    ['1C P 1S P 2NT P', 'S', 'AJ82.KQ2.A83.Q75', '6NT'],
    ['1D P 1H P 2NT P 3H P', 'N', 'AQJ2.K2.AJ872.KQ', '3NT'],
    ['1C 1S 2NT P', 'N', '2.KJ82.AK3.AJ875', '3NT'],
    ['1D 1S 1NT P', 'N', 'A2.KJ82.AK732.J5', '2NT'],
    ['2H X P 2NT P', 'E', 'AK82.K2.AQJ2.K75', '3NT'],
    ['2NT P 3C X', 'N', 'AKQ2.KJ2.AQ2.J75', '3S'],
    ['2C P 2D P 2NT P 3C X', 'N', 'AK2.AQ2.KQ82.AJ7', '3D'],
    ['2NT P 3C P 3D P', 'S', 'AQ82.KJ2.A83.Q75', '6NT'],
    ['1D P 1H P 2NT P 3H P', 'N', 'AQ2.K82.AJ872.KQ', '4H'],
    ['1S 2C 3C P', 'N', 'AKJ82.K72.3.AJ85', '4S'],
    ['1H 1S 2H P', 'N', '72.AKJ82.KQ2.J85', 'P'],
    ['1D 1H 1S 2H 2S P', 'S', 'KQJ82.73.82.AJ85', '4S'],
    ['1C P 1H P 1S P 2D P', 'N', 'KJ82.A2.QJ3.AQ82', '3NT'],
    ['1D P 1H P 2NT P 4NT P', 'N', 'AQ2.K82.AJ872.KQ', '6NT'],
    ['1D P 1H P 2NT P 4NT P', 'N', 'AQ2.K82.AJ872.KJ', 'P'],
    ['2C P 2D P 2NT P', 'S', 'AJ2.K82.Q832.752', '4NT'],
    ['1D 1S X P 2NT P', 'S', '82.KJ8642.A32.75', '4H'],
    ['1D 1H X P', 'N', 'K2.AQ2.AKQJ82.J2', '3D'],
    ['1D P P X P 1NT P', 'W', 'AQ82.KJ82.83.AQ2', '2NT'],
    ['1H P 1S P 2C P', 'S', 'AQJ82.K82.A73.72', '4H'],
    ['1S P 2C P 2S P 2NT P', 'N', 'AQJ872.82.A72.K2', '3S'],
    ['1S P 2C P 2S P 3S P 4C P', 'S', 'K82.AQ2.J2.KJ852', '4S'],
    ['1H P 2NT P', 'N', 'K82.AQJ82.A73.K2', '3H'],
    ['1H P 2NT P', 'N', 'K82.AQJ82.J73.K2', '4H'],
    ['2S X', 'S', 'K82.AQ82.A73.KJ2', '4S'],
    ['2H 3D', 'S', 'A2.KJ82.74.AQJ82', '4H'],
    ['1NT 2D', 'S', 'AJ8752.Q2.93.K82', '3S'],
    ['1NT 2D 3S P', 'N', 'K4.K632.K76.AQ85', '4S'],
    ['1H P 1S P', 'N', 'QJ.AKT52.73.AKQ7', '3H'],
    ['1D P 1H P 1S P', 'S', 'T6.A8642.AQJT7.T', '2C'],
    ['1C P 1D P 1H P', 'S', 'QJ83.T.AK62.AJ72', '3NT'],
    ['1D P 1S P 2C P', 'S', 'Q976.AT5.A763.A6', '3NT'],
    ['1S 2C P P X P', 'S', '983.T76543.4.AJ5', '2H'],
    ['1H P 2C P', 'N', 'K753.KQJ765.J.Q9', '2H'],
    ['1C 1S 2C P P', 'E', 'AQ872.KT986.4.K6', '2H'],
    ['1C 1S 3C P P', 'E', 'KJ843.AJT9.AK4.4', '4S'],
    ['1S 2C 3C P', 'N', 'KJ842.2.QJ73.AQ6', '4S'],
    ['1S 2C P 2H', 'N', 'QJ6543.753.AT.A3', '2S'],
    ['2S 3C', 'S', 'Q6.K98643.AKT.QJ', '3H'],
    ['1NT 2D', 'S', 'J8752.82.973.K82', '2S'],
    ['3D P', 'S', 'AJ872.KQ82.A3.K2', '3NT'],
    ['1S 2C', 'S', 'Q82.AJ82.Q973.K2', '3C'],
    ['1S 2C', 'S', 'Q82.J8752.3.A872', '2S'],
    ['1D P', 'S', 'T82.KQJ82.AQ72.2', '1H'],
    ['1C P 1H P 1S P', 'S', 'AJ82.KQ82.Q32.J7', '4S'],
    ['1NT P', 'S', '2.K82.AJ872.T872', '2NT'],
    ['1S P 2C P 2S P 3S P 4S P', 'S', 'K82.AQ2.A2.KJ852', '4NT'],
    ['1C 1H 2C', 'W', 'KJ82.AQ82.AJ3.K2', '4H'],
    ['1H 2D P 2S P', 'E', 'K82.A2.AK762.862', '3S'],
    ['1S 2C P 2H P 3C P', 'W', '82.AKQJT82.J3.72', '4H'],
    ['1C 1H 2H P', 'N', 'AQ2.KQ4.82.KJ765', '3NT'],
    ['1H 2D P 3H P', 'E', 'Q2.7.AJ8753.KJ62', '4D'],
    ['1C X XX', 'W', '43.864.QT863.943', '1D'],
    ['1C P P X P', 'E', 'A53.QJT8.A53.932', '2H'],
    ['1D 1S X P', 'N', 'AT2.K2.KJ872.942', '2D'],
    ['1D P 2C P 2H P', 'S', 'AK2.72.KT2.AKJ75', '3NT'],
    ['2NT P 3C P 3D P', 'S', 'J732.94.K872.832', '3NT'],
    ['2C P 2D P 2NT P 3C P 3H P', 'S', '753.J852.872.432', '4H'],
    ['2S P 2NT P 3S P', 'S', '2.AKJ2.Q72.KJ852', 'P'],
    ['1S P 2S P 3C P', 'S', 'JT83.T95.KQT.765', '3S'],
    ['1H P 2H P 3C P', 'S', '8732.QJT8.Q87.A2', '4H'],
    ['1H P 2H P 3C P', 'S', '8732.JT98.Q87.J2', '3H'],
  ] as const)('D34: concrete continuation %s -> %s', (auction, seat, hand, call) => {
    const d = ask(auction.split(' '), seat, parseHand(hand));
    expect(d.call).toBe(call);
    expect(d.mode).toBe('hard');
  });

  it('D34: 19 HCP and only three spades must not soft-jump to 4S', () => {
    const d = ask(['1H', 'P', '1S', 'P'], 'N', parseHand('QJ4.AKT52.7.AKQ7'));
    expect(d.call).not.toBe('4S');
  });

  it('weak hands Pass over 1C/1D/1S/2x by system rule, not no-state fallback', () => {
    for (const [auction, seat] of [
      [['1C'], 'E'],
      [['1D'], 'E'],
      [['1S'], 'E'],
      [['2D'], 'E'],
      [['2H'], 'E'],
      [['2S'], 'E'],
    ] as const) {
      const ctx = resolveContext(system, auction as any, 'N', seat);
      expect(ctx, auction.join(' ')).toBeTruthy();
      const d = ask([...auction], seat);
      expect(d.call, auction.join(' ')).toBe('P');
      expect(d.mode, auction.join(' ')).toBe('hard');
      expect(d.ruleId, auction.join(' ')).toMatch(/pass/i);
    }
  });

  it('covers 3C/3D preempts and advancer/balancing seats after a preempt', () => {
    const cases: Array<{ auction: string[]; seat: 'E' | 'S' | 'W' | 'N' }> = [
      { auction: ['3C'], seat: 'E' },
      { auction: ['3D'], seat: 'E' },
      { auction: ['3S', 'P'], seat: 'S' },
      { auction: ['3S', 'P', 'P'], seat: 'W' },
      { auction: ['P', '3S', 'P', 'P'], seat: 'N' },
    ];
    for (const { auction, seat } of cases) {
      const ctx = resolveContext(system, auction as any, 'N', seat);
      expect(ctx, `${auction.join(' ')} @${seat}`).toBeTruthy();
      const d = ask(auction, seat);
      expect(d.mode, `${auction.join(' ')} @${seat}`).not.toBe('fallback');
      expect(d.ruleId, `${auction.join(' ')} @${seat}`).toBeTruthy();
    }
  });

  it('covers 1M-1NT overcall continuations and competitive raises', () => {
    const cases: Array<{ auction: string[]; seat: 'S' | 'W' | 'N' }> = [
      { auction: ['1S', '1NT'], seat: 'S' },
      { auction: ['1S', '1NT', '2S'], seat: 'W' },
      { auction: ['1D', '1S', '2D', '2S'], seat: 'N' },
      { auction: ['1C', '1NT'], seat: 'S' },
    ];
    for (const { auction, seat } of cases) {
      const ctx = resolveContext(system, auction as any, 'N', seat);
      expect(ctx, `${auction.join(' ')} @${seat}`).toBeTruthy();
      const d = ask(auction, seat, parseHand('AQJ32.K32.Q32.32'));
      expect(d.mode, `${auction.join(' ')} @${seat}`).not.toBe('fallback');
      expect(d.ruleId, `${auction.join(' ')} @${seat}`).toBeTruthy();
    }
  });

  it('weak hand Passes over 1NT by system rule', () => {
    const d = ask(['1NT'], 'E');
    expect(d.call).toBe('P');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_oc_1nt_pass');
  });

  it('covers weak-two balancing 2H-P-P-?', () => {
    const ctx = resolveContext(system, ['2H', 'P', 'P'], 'N', 'W');
    expect(ctx).toBeTruthy();
    const d = ask(['2H', 'P', 'P'], 'W', parseHand('AQJ32.K32.Q32.32'));
    expect(d.mode).not.toBe('fallback');
    expect(d.ruleId).toBeTruthy();
  });

  it('does not leave common competitive continuations without a state', () => {
    const auctions: Array<{ auction: string[]; seat: 'N' | 'E' | 'S' | 'W' }> = [
      { auction: ['1C', '1S', 'P', '2C'], seat: 'N' },
      { auction: ['1H', 'P', '1S'], seat: 'W' },
      { auction: ['1C', '1D', '1H'], seat: 'W' },
      { auction: ['1S', '2C', '2S', '3C'], seat: 'N' },
    ];
    for (const { auction, seat } of auctions) {
      expect(resolveContext(system, auction as any, 'N', seat), auction.join(' ')).toBeTruthy();
    }
  });

  it('competitive tail does not climb to the 7-level without a slam agreement', () => {
    const d = ask(['1S', '2H', '2S', '3H', '3S', '4H'], 'S', parseHand('AQJ32.K32.Q32.32'));
    expect(['P', '4S', 'X']).toContain(d.call);
    expect(d.call.startsWith('5') || d.call.startsWith('6') || d.call.startsWith('7')).toBe(false);
  });

  it('covers uncontested constructive sequences that used to fall into the competitive tail', () => {
    const cases: Array<{ auction: string[]; seat: 'N' | 'S'; hand: string; expect: string[] }> = [
      { auction: ['1D', 'P', '1H', 'P', '1S', 'P'], seat: 'S', hand: 'K52.AQJ84.A4.J63', expect: ['2C'] },
      { auction: ['1C', 'P', '1S', 'P', '2C', 'P'], seat: 'S', hand: 'AQJ952.QT3.Q7.63', expect: ['3S', '4S'] },
      { auction: ['1H', 'P', '1S', 'P', '3H', 'P'], seat: 'S', hand: '7642.4.KQT52.KJ3', expect: ['4H'] },
      { auction: ['1NT', 'P', '3NT', 'P', '4NT', 'P'], seat: 'S', hand: 'KQJ4.A52.KJ3.Q54', expect: ['6NT', 'P'] },
      { auction: ['2C', 'P', '2D', 'P', '2S', 'P'], seat: 'S', hand: '5.T6.T762.AKJT62', expect: ['3C', '3NT'] },
    ];
    for (const c of cases) {
      const ctx = resolveContext(system, c.auction as any, 'N', c.seat);
      expect(ctx, c.auction.join(' ')).toBeTruthy();
      expect(ctx!.state.id, c.auction.join(' ')).not.toBe('gen_competitive_tail');
      const d = chooseBid({
        system, auction: c.auction as any, dealer: 'N', vulnerability: 'None',
        seat: c.seat, hand: parseHand(c.hand), knowledge: emptyKnowledge(),
      });
      expect(c.expect, `${c.auction.join(' ')} got ${d.call}`).toContain(d.call);
    }
  });

  it('opens 1S with 5-5 majors and allows 1NT with a 5-card major 5332', () => {
    const fiveFive = chooseBid({
      system, auction: [], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AQJ85.KQJ85.32.3'), knowledge: emptyKnowledge(),
    });
    expect(fiveFive.call).toBe('1S');
    const nt = chooseBid({
      system, auction: [], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AQJ52.KJ4.QT9.K7'), knowledge: emptyKnowledge(),
    });
    expect(nt.call).toBe('1NT');
    expect(nt.ruleId).toBe('r_open_1nt');
    const denyFiveMajor = (nt.inference.added ?? []).some((e) =>
      e.source === 'rule' && JSON.stringify(e).includes('5 张以上高花'),
    );
    expect(denyFiveMajor).toBe(false);
    expect(JSON.stringify(nt.inference.derivedDenies)).not.toMatch(/5 张以上高花/);
  });

  it('raises 2C majors at the three level with a minimum, and opens the longer major first', () => {
    const raise = chooseBid({
      system, auction: ['2C', 'P', '2D', 'P', '2S', 'P'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('T82.KJT.JT2.T652'), knowledge: emptyKnowledge(),
    });
    expect(raise.call).toBe('3S');
    const longer = chooseBid({
      system, auction: [], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AQJ85.KQJ854.2.3'), knowledge: emptyKnowledge(),
    });
    expect(longer.call).toBe('1H');
  });

  it('free-bids a five-card major over their minor preempt instead of a thin negative double', () => {
    const d = chooseBid({
      system, auction: ['1C', '3D'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('AJ843.65.8.KJT75'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3S');
  });

  it('runs out of a doubled 1NT with a four-card suit and sandwiches with a long minor', () => {
    const run = chooseBid({
      system, auction: ['1NT', 'X'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('9875.T942.8764.2'), knowledge: emptyKnowledge(),
    });
    expect(['2D', '2H', '2S']).toContain(run.call);
    const sand = chooseBid({
      system, auction: ['1C', 'P', '1S'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'W', hand: parseHand('.KJ7.A975432.QJ2'), knowledge: emptyKnowledge(),
    });
    expect(sand.call).toBe('2D');
  });

  it('Ogust 2NT inquiry has a natural answer when the convention is off, and a systemic answer when on', () => {
    const off = chooseBid({
      system, auction: ['2S', 'P', '2NT', 'P'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('QJ9752.K73.A4.T9'), knowledge: emptyKnowledge(),
    });
    expect(off.call).not.toBe('P');
    expect(off.mode).not.toBe('fallback');
    const all = Object.fromEntries(Object.keys(BUILTIN_SYSTEMS[0]!.conventions).map((k) => [k, true]));
    const onSys = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: all } });
    const on = chooseBid({
      system: onSys, auction: ['2S', 'P', '2NT', 'P'] as any, dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('KQJ852.74.92.873'), knowledge: emptyKnowledge(),
    });
    expect(['3C', '3S']).toContain(on.call);
  });

  it('D34: fourth seat still opens a standard 12+ hand when the rule of 15 is short', () => {
    const d = chooseBid({
      system, auction: ['P', 'P', 'P'] as any, dealer: 'W', vulnerability: 'EW',
      seat: 'S', hand: parseHand('Q.K75.JT762.AK42'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('1D');
    expect(d.mode).not.toBe('fallback');
  });

  it('D34: 2C waiting stays 2D without a good suit, and a seven-card major invites after 1NT', () => {
    expect(chooseBid({
      system, auction: ['2C', 'P'] as any, dealer: 'S', vulnerability: 'All',
      seat: 'N', hand: parseHand('-.QT76.K96.K98542'), knowledge: emptyKnowledge(),
    }).call).toBe('2D');
    expect(chooseBid({
      system, auction: ['P', '1S', 'P', '1NT', 'P'] as any, dealer: 'E', vulnerability: 'None',
      seat: 'S', hand: parseHand('KQJT974.542.Q.KJ'), knowledge: emptyKnowledge(),
    }).call).toBe('3S');
  });

  it('D34: invitational and game-force continuations do not die in the competitive tail', () => {
    const afterMinor = chooseBid({
      system, auction: ['P', '1C', 'P', '1D', 'P', '2C', 'P'] as any, dealer: 'E', vulnerability: 'EW',
      seat: 'N', hand: parseHand('8.72.AKJ43.Q7543'), knowledge: emptyKnowledge(),
    });
    expect(afterMinor.call).not.toBe('P');
    expect(afterMinor.mode).not.toBe('fallback');
    const accept = chooseBid({
      system, auction: ['P', '1D', 'P', '1S', 'P', '1NT', 'P', '3S', 'P'] as any, dealer: 'W', vulnerability: 'NS',
      seat: 'N', hand: parseHand('Q76.64.KJ974.AJ6'), knowledge: emptyKnowledge(),
    });
    expect(accept.call).toBe('4S');
    const reverse = chooseBid({
      system, auction: ['P', '1C', 'P', '1D', 'P', '1H', 'P'] as any, dealer: 'W', vulnerability: 'NS',
      seat: 'S', hand: parseHand('7654.K8.KQT74.A4'), knowledge: emptyKnowledge(),
    });
    expect(reverse.call).not.toBe('P');
    expect(reverse.mode).not.toBe('fallback');
  });

  it('D34: strong-club and minor rebids continue to game instead of Blackwood or Pass', () => {
    const afterClubs = chooseBid({
      system, auction: ['2C', 'P', '2D', 'P', '2S', 'P', '3C', 'P'] as any, dealer: 'S', vulnerability: 'All',
      seat: 'S', hand: parseHand('AKQJ53.K8.Q432.A'), knowledge: emptyKnowledge(),
    });
    expect(['3S', '3NT']).toContain(afterClubs.call);
    const minorRebid = chooseBid({
      system, auction: ['P', 'P', 'P', '1D', 'P', '1S', 'P', '2C', 'P', '2S', 'P'] as any, dealer: 'W', vulnerability: 'EW',
      seat: 'S', hand: parseHand('Q.K75.JT762.AK42'), knowledge: emptyKnowledge(),
    });
    expect(minorRebid.call).not.toBe('P');
    expect(minorRebid.mode).not.toBe('fallback');
    const raise = chooseBid({
      system, auction: ['P', '1C', 'P', '1D', 'P', '2C', 'P', '3C', 'P'] as any, dealer: 'E', vulnerability: 'EW',
      seat: 'S', hand: parseHand('KT74.QJ5.Q.A9862'), knowledge: emptyKnowledge(),
    });
    expect(raise.call).not.toBe('P');
    expect(raise.mode).not.toBe('fallback');
  });

  it('D34: limit raises are accepted with 12, 1NT rebids are not passed with values, and game is not followed by Blackwood on 19', () => {
    expect(chooseBid({
      system, auction: ['P', '1H', 'P', '3H', 'P'] as any, dealer: 'E', vulnerability: 'None',
      seat: 'S', hand: parseHand('7.KQ763.AQT5.J64'), knowledge: emptyKnowledge(),
    }).call).toBe('4H');
    const afterNt = chooseBid({
      system, auction: ['P', '1C', 'P', '1D', 'P', '1NT', 'P'] as any, dealer: 'E', vulnerability: 'None',
      seat: 'N', hand: parseHand('K863.9.K9874.KJ6'), knowledge: emptyKnowledge(),
    });
    expect(afterNt.call).not.toBe('P');
    expect(afterNt.mode).not.toBe('fallback');
    expect(chooseBid({
      system, auction: ['2C', 'P', '2D', 'P', '2S', 'P', '3C', 'P', '3S', 'P', '4S', 'P'] as any, dealer: 'S', vulnerability: 'All',
      seat: 'S', hand: parseHand('AKQJ53.K8.Q432.A'), knowledge: emptyKnowledge(),
    }).call).toBe('P');
    expect(chooseBid({
      system, auction: [] as any, dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AK3.KJ5.AQT843.A'), knowledge: emptyKnowledge(),
    }).call).toBe('1D');
  });

  it('D34: competitive and invitational auctions do not sell out below the making game or slam', () => {
    const bid = (auction: string[], seat: 'N' | 'E' | 'S' | 'W', hand: string, dealer: 'N' | 'E' | 'S' | 'W' = 'N') =>
      chooseBid({
        system, auction: auction as any, dealer, vulnerability: 'None',
        seat, hand: parseHand(hand), knowledge: emptyKnowledge(),
      }).call;

    // 争叫 2♥ 后对方回到 2♠，8 张红心继续叫
    expect(bid(['1S', '2C', 'P', '2H', '2S', 'P', 'P'], 'S', '7.AKQJT984.942.Q', 'W')).not.toBe('P');
    // 1♠ 争叫后对方 3♣，16 点 5 张黑桃进局
    expect(bid(['P', 'P', '1C', '1S', '3C', 'P', 'P'], 'N', 'KJ843.AJT9.AK4.4', 'E')).toBe('4S');
    // 1♥ 被 2♦ 争叫，9 点不能直接 Pass
    expect(bid(['P', 'P', '1H', '2D'], 'S', '72.KT.AT862.Q832', 'S')).not.toBe('P');
    // 1♠ 被 2♣ 争叫，3 张支持做弱加叫
    expect(bid(['1S', '2C'], 'W', '983.T76543.4.AJ5', 'E')).toBe('2S');
    // 开叫 20 点，同伴自由叫 2♠ 后不能 Pass
    expect(bid(['1C', '2D', '2S', 'P'], 'W', 'AK.QJ98.J.AKQ543', 'W')).not.toBe('P');
    // Jacoby 后 18 点继续满贯试探
    expect(bid(['P', '1H', 'P', '2NT', 'P', '3H', 'P', '4H', 'P'], 'W', 'QJ86.AKJT5.T3.AK', 'S')).toBe('4NT');
    // 二盖一成局后 15 点继续满贯试探
    expect(bid(['P', '1H', 'P', '2C', 'P', '2H', 'P', '3H', 'P', '4H', 'P'], 'W', 'A98.A43.3.AKT753', 'N')).toBe('4NT');
    // 1♦-1♥-1♠ 后 3♥ 邀请，14 点不能 Pass
    expect(bid(['P', '1D', 'P', '1H', 'P', '1S', 'P', '3H', 'P'], 'W', 'AK82.5.K532.A963', 'S')).not.toBe('P');
    // 长套试探被拒后，13 点 5-5 继续进局
    expect(bid(['1S', 'P', '2S', 'P', '3C', 'P', '3S', 'P'], 'N', 'AJT52.Q9.Q.AT652')).toBe('4S');
    // 1NT 后再叫 2♠，开叫人 4 张黑桃加叫
    expect(bid(['P', '1C', 'P', '1D', 'P', '1NT', 'P', '2S', 'P'], 'S', 'AT42.AJ.JT5.QT82', 'E')).not.toBe('P');
  });
});
