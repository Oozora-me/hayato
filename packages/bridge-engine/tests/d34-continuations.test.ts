import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem } from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge } from '../src';

/**
 * 需求对应：D34（有敌手/无敌手整副牌对照 BridgeBidder）。
 * 这些局面来自 400 副验证集里仍落后的续叫，不是单步语料。
 */
describe('D34 continuation holes on the 400-board validation set', () => {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);
  const bid = (auction: string[], seat: 'N' | 'E' | 'S' | 'W', hand: string, dealer: 'N' | 'E' | 'S' | 'W') =>
    chooseBid({
      system, auction: auction as never, dealer, vulnerability: 'None',
      seat, hand: parseHand(hand), knowledge: emptyKnowledge(),
    });

  it('after 1NT transfer superaccept 3H, responder continuation is discussed', () => {
    const d = bid(['1NT', 'P', '2D', 'P', '3H', 'P'], 'S', 'Q2.J8532.T74.J62', 'N');
    expect(d.ruleId).toBe('r_t2d_sa_pass');
    expect(d.call).toBe('P');
  });

  it('after 1NT transfer superaccept 3H, 8+ accepts game in hearts', () => {
    const d = bid(['1NT', 'P', '2D', 'P', '3H', 'P'], 'S', 'Q2.KJ853.T74.Q62', 'N');
    expect(d.ruleId).toBe('r_t2d_sa_4h');
    expect(d.call).toBe('4H');
  });

  it('opener with 16 HCP and 6 hearts does not pass partner competitive 2NT', () => {
    const d = bid(['P', 'P', '1H', '2D', '2NT', 'P'], 'N', 'AKJ.QJ9876.Q5.KT', 'S');
    expect(d.call).not.toBe('P');
    expect(['3H', '4H', '3NT']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('advancer with 10 HCP raises partner 2NT overcall to 3NT', () => {
    const d = bid(['P', '2D', '2NT', 'P'], 'W', '65.T3.AJT8.AJ653', 'W');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('10 HCP does not accept a 2NT invite', () => {
    const d = bid(['1H', 'P', '1NT', 'P', '2NT', 'P'], 'S', 'KJ85.Q76.J32.Q43', 'N');
    expect(d.call).toBe('P');
  });

  it('11 HCP balancing 1NT does not accept partner 2NT invite', () => {
    const d = bid(['1C', 'P', 'P', '1NT', 'P', '2NT', 'P'], 'N', 'QJ4.A73.T872.A42', 'E');
    expect(d.call).toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('15 HCP 1NT overcall accepts partner 2NT invite', () => {
    const d = bid(['1C', '1NT', 'P', '2NT', 'P'], 'W', 'AQ4.KJ3.Q82.AJ75', 'S');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('18 HCP opener does not pass partner 2H after 1D-1H-1S', () => {
    const d = bid(['1D', 'P', '1H', 'P', '1S', 'P', '2H', 'P'], 'E', 'KQ63.AKQ.QJT2.JT', 'E');
    expect(d.call).not.toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('12 HCP opener does not pass partner 2NT after rebidding 2D', () => {
    const d = bid(['P', '1S', 'P', '1NT', 'P', '2D', 'P', '2NT', 'P'], 'N', 'KQ854.83.KT84.A9', 'W');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('balancing over 1S with 11 HCP and 5 hearts bids 2H, not 3H', () => {
    const d = bid(['1S', 'P', 'P'], 'E', 'A86.AJ962.Q.T854', 'S');
    expect(d.call).toBe('2H');
    expect(d.mode).toBe('hard');
  });

  it('17 HCP opener does not ask keycards after 4H unless partner used Jacoby 2NT', () => {
    const d = bid(['P', '1H', 'P', '2C', 'P', '3H', 'P', '4H', 'P'], 'S', 'AT7.KJ8653.AKQ.2', 'E');
    expect(d.call).toBe('P');
    expect(d.ruleId).not.toBe('r_gf_slam_try_jacoby');
  });

  it('after 1C-1H, 10 HCP and 6 clubs raises clubs instead of jumping in a 4-card diamond suit', () => {
    const d = bid(['P', 'P', 'P', '1C', '1H'], 'S', 'J2.3.AQT5.QJ9762', 'E');
    expect(d.call).not.toBe('3D');
    expect(['2C', '3C', 'X']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('14 HCP opener with 4-card support does not stop in 2S after a free 1S', () => {
    const d = bid(['P', '1C', '1D', '1S', 'P'], 'N', 'K862.K962.Q.AQ62', 'W');
    expect(['3S', '4S']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('1NT opener does not pass after partner ran to 2H', () => {
    const d = bid(['1NT', 'X', '2H', 'P'], 'N', 'QJT6.KJ.J94.AK85', 'N');
    expect(['2NT', '3NT']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('natural 2D over 1NT needs 6 diamonds', () => {
    const d = bid(['P', '1NT'], 'N', 'A62.J75.AJT98.97', 'S');
    expect(d.call).not.toBe('2D');
  });

  it('after 1D-1H-1S, 11 HCP and 5-5 in the red suits uses fourth suit rather than jumping to 4H', () => {
    const d = bid(['P', '1D', 'P', '1H', 'P', '1S', 'P'], 'E', 'T6.A8642.AQJT7.T', 'S');
    expect(d.call).toBe('2C');
    expect(d.mode).toBe('hard');
  });

  it('12 HCP opener accepts partner 2NT invite', () => {
    const d = bid(['1D', 'P', '2NT', 'P'], 'W', '7.AK65.AJ982.853', 'W');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('after 1D-1S-1NT, 11 HCP and 4 spades does not jump to 3S', () => {
    const d = bid(['1D', 'P', '1S', 'P', '1NT', 'P'], 'W', 'AJ85.542.5.AQ972', 'E');
    expect(d.call).not.toBe('3S');
    expect(d.mode).toBe('hard');
  });

  it('after partner doubles a weak two and opponents raise, 15 HCP and 5 spades competes', () => {
    const d = bid(['2H', 'X', '3H', 'P', 'P'], 'W', 'AQT62.-.A432.AJ76', 'S');
    expect(d.call).not.toBe('P');
    expect(['3S', '4S', 'X']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('overcaller with 6 hearts does not pass partner 1S', () => {
    const d = bid(['1C', '1H', 'P', '1S', 'P'], 'N', 'Q9.KJT864.6.QT63', 'W');
    expect(d.call).toBe('2H');
    expect(d.mode).toBe('hard');
  });

  it('15 HCP and 5-4 after 1S-1NT rebids the second suit, not 3S', () => {
    const d = bid(['1S', 'P', '1NT', 'P'], 'N', 'AT853.A3.K762.A4', 'N');
    expect(d.call).toBe('2D');
    expect(d.mode).toBe('hard');
  });

  it('15 HCP and 5-6 minors after 1S-1NT rebids clubs, not 3S', () => {
    const d = bid(['P', 'P', 'P', '1S', 'P', '1NT', 'P'], 'S', 'AQJ63.7.J.AK8543', 'W');
    expect(d.call).toBe('2C');
    expect(d.mode).toBe('hard');
  });

  it('15 HCP and 3-card heart support after 1D-1H raises to 2H, not 3H', () => {
    const d = bid(['P', 'P', '1D', 'P', '1H', 'P'], 'S', '5.AT2.AJ984.KQJ7', 'N');
    expect(d.call).toBe('2H');
    expect(d.mode).toBe('hard');
  });

  it('8 HCP after Stayman finds no major fit does not invite 2NT', () => {
    const d = bid(['1NT', 'P', '2C', 'P', '2H', 'P'], 'S', 'KJ96.84.T86.KJ98', 'N');
    expect(d.call).not.toBe('2NT');
    expect(d.call).not.toBe('3NT');
  });

  it('15 HCP 1NT opener does not accept partner 2NT invite', () => {
    const d = bid(['1NT', 'P', '2C', 'P', '2H', 'P', '2NT', 'P'], 'N', 'QT.KQT5.Q432.AQT', 'N');
    expect(d.call).toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('18 HCP and 3 spades raises partner free 1S to 4S instead of 3NT', () => {
    const d = bid(['P', '1D', '1H', '1S', 'P'], 'S', 'AK5.6.AKT943.A54', 'E');
    expect(d.call).toBe('4S');
    expect(d.mode).toBe('hard');
  });

  it('12 HCP balancing 1NT does not accept partner 2NT invite', () => {
    const d = bid(['1H', 'P', 'P', '1NT', 'P', '2NT', 'P'], 'S', '7654.K8.KQT74.A4', 'W');
    expect(d.call).toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('13 HCP balanced opposite partner balancing 1NT bids 3NT', () => {
    const d = bid(['1C', 'P', 'P', '1NT', 'P'], 'S', 'KT2.J962.KQ6.KJ3', 'E');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('17 HCP opener does not pass partner competitive 3C', () => {
    const d = bid(['P', 'P', 'P', '1C', '1H', '3C', 'P'], 'N', 'K4.KQJ.J9.AKT843', 'E');
    expect(d.call).not.toBe('P');
    expect(['3NT', '5C', '4C']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('8 HCP does not bid 2NT over partner 1NT overcall', () => {
    const d = bid(['P', 'P', '1C', '1NT'], 'W', 'AJ65.QJ54.T53.76', 'W');
    expect(d.call).not.toBe('2NT');
  });

  it('18 HCP and 5 spades still competes with 3S after partner doubles and opponents raise', () => {
    const d = bid(['1S', 'P', 'P', '2H', 'X', '3H', 'P', 'P'], 'S', 'KJT74.K.K52.AKJ7', 'S');
    expect(d.call).toBe('3S');
    expect(d.mode).toBe('hard');
  });

  it('after fourth-suit 2NT, 5-5 in the red suits rebids diamonds', () => {
    const d = bid(['P', '1D', 'P', '1H', 'P', '1S', 'P', '2C', 'P', '2NT', 'P'], 'E', 'T6.A8642.AQJT7.T', 'S');
    expect(d.call).toBe('3D');
    expect(d.mode).toBe('hard');
  });

  it('15 HCP after keycard 5C bids the heart slam', () => {
    const d = bid(['P', '1H', 'P', '2C', 'P', '2H', 'P', '3H', 'P', '4H', 'P', '4NT', 'P', '5C', 'P'], 'W', 'A98.A43.3.AKT753', 'N');
    expect(d.call).toBe('6H');
    expect(d.mode).toBe('hard');
  });

  it('17 HCP after keycard 5H does not bid a slam that needs 12 tricks', () => {
    const d = bid(['1H', 'P', '2C', 'P', '2H', 'P', '3H', 'P', '4H', 'P', '4NT', 'P', '5H', 'P'], 'N', 'K5.AJ6.KQJ.QJ943', 'S');
    expect(d.call).toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('17 HCP advances 3NT after partner overcalls 1H', () => {
    const d = bid(['1C', '1H', 'P'], 'S', 'KJT7.Q.AK2.KJ874', 'W');
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('reopening with 15 HCP and 6 diamonds bids 3D rather than double', () => {
    const d = bid(['P', 'P', '1D', '1H', 'P', 'P'], 'N', 'AJ75.A7.AQT963.2', 'S');
    expect(d.call).toBe('3D');
    expect(d.mode).toBe('hard');
  });

  it('14 HCP doubles a 3S preempt', () => {
    const d = bid(['3S'], 'E', 'AT.KQJ6.J987.QJ8', 'N');
    expect(d.call).toBe('X');
    expect(d.mode).toBe('hard');
  });

  it('after redouble and 1H, 12 HCP and 6 spades competes', () => {
    const d = bid(['P', '1D', 'X', 'XX', '1H', 'P', 'P'], 'N', 'KQT853.T.AQJT.65', 'E');
    expect(['1S', '2S']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('after fourth-suit diamonds, opener with 4-card support raises diamonds', () => {
    const d = bid(['P', '1D', 'P', '1H', 'P', '1S', 'P', '2C', 'P', '2NT', 'P', '3D', 'P'], 'W', 'AK82.5.K532.A963', 'S');
    expect(['4D', '5D', '6D', '4NT']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('8 HCP and 3 spades raises partner competitive 3S to game', () => {
    const d = bid(['2H', 'X', '3H', 'P', 'P', '3S', 'P'], 'E', 'K93.75.985.KQT83', 'S');
    expect(d.call).toBe('4S');
    expect(d.mode).toBe('hard');
  });

  it('8 HCP does not overcall 2C over 1NT', () => {
    const d = bid(['P', '1NT'], 'S', 'J73.Q.Q87.KT8743', 'N');
    expect(d.call).toBe('P');
  });

  it('10 HCP does not overcall 3C over a weak 2S', () => {
    const d = bid(['2S'], 'E', '84.AQ2.J63.K9643', 'N');
    expect(d.call).not.toBe('3C');
  });

  it('10 HCP does not jump to 3H over 1S', () => {
    const d = bid(['P', '1D', '1S', 'P'], 'E', 'K2.QJT54.J9.K654', 'E');
    expect(d.call).not.toBe('3H');
  });

  it('9 HCP rebids 1NT rather than 2C after 1C-1D-1H', () => {
    const d = bid(['P', 'P', 'P', '1C', 'P', '1D', 'P', '1H', 'P'], 'N', 'K74.JT.AJ874.754', 'W');
    expect(d.call).toBe('1NT');
    expect(d.mode).toBe('hard');
  });

  it('after partner raises diamonds to 4D, 5-5 red suits continue toward slam', () => {
    const d = bid(['P', '1D', 'P', '1H', 'P', '1S', 'P', '2C', 'P', '2NT', 'P', '3D', 'P', '4D', 'P'], 'E', 'T6.A8642.AQJT7.T', 'S');
    expect(['4NT', '5D', '6D']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });

  it('6-7 HCP pass partner jump raise 3H after 1C-1H instead of falling back', () => {
    const six = bid(['1C', 'P', '1H', 'P', '3H', 'P'], 'N', 'J.86532.KT92.Q64', 'S');
    expect(six.call).toBe('P');
    expect(six.mode).toBe('hard');
    const seven = bid(['P', 'P', 'P', '1C', 'P', '1H', 'P', '3H', 'P'], 'W', 'JT65.AJ43.973.J3', 'S');
    expect(seven.call).toBe('P');
    expect(seven.mode).toBe('hard');
  });

  it('after RKCB 5H with clubs agreed, place 6C rather than pass', () => {
    const d = bid(['1D', 'P', '2C', 'P', '3C', 'P', '4NT', 'P', '5H', 'P'], 'W', 'KQ.AKQT4.73.K952', 'E');
    expect(d.call).toBe('6C');
    expect(d.mode).toBe('hard');
  });

  it('12 HCP and 8 hearts rebid hearts after 1C-1H-1S instead of undiscussed fallback', () => {
    const d = chooseBid({
      system, auction: ['P', '1C', 'P', '1H', 'P', '1S', 'P'] as never, dealer: 'W', vulnerability: 'All',
      seat: 'S', hand: parseHand('7.AKQJT984.942.Q'), knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('P');
    expect(['2H', '3H', '4H']).toContain(d.call);
    expect(d.mode).toBe('hard');
  });
});
