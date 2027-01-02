import { describe, expect, it } from 'vitest';
import { BUILTIN_SYSTEMS, computeCallFacts, evaluateWhen, loadSystem } from '../src';
import type { Call } from '../src';

/**
 * 需求对应：D-001 / D5 叫牌推理、D31-D33（规则引擎质量、覆盖、可解释性）；设计 08 §3.1 facts v2。
 */
const system = loadSystem(BUILTIN_SYSTEMS[0]!);
const factsOf = (auction: Call[], seat: 'N' | 'E' | 'S' | 'W', dealer: 'N' | 'E' | 'S' | 'W' = 'N') =>
  computeCallFacts({ auction, dealer, seat, system });

describe('facts v2 (D5/D31)', () => {
  it('tracks my/partner/opp calls, suits and opening ownership', () => {
    const f = factsOf(['P', 'P', '1H', '1S'], 'N');
    expect(f.my_last_call).toBeUndefined();
    expect(f.my_suit).toBe('none');
    expect(f.partner_opened).toBe(true); // S (partner of N) opened 1H after two passes
    expect(f.opening_side).toBe('ours');
    expect(f.partner_opened_suit).toBe('H');
    expect(f.partner_first_call).toBe('1H');
    expect(f.partner_last_call).toBe('1H');
    expect(f.opp_last_call).toBe('1S');
    expect(f.opp_suit).toBe('S');
    expect(f.opp_first_suit).toBe('S');
    expect(f.opp_high_level).toBe(1);
    expect(f.highest_bid).toBe('1S');
    expect(f.highest_bid_level).toBe(1);
    expect(f.highest_bid_suit).toBe('S');
    expect(f.highest_bid_by).toBe('theirs');
    expect(f.phase).toBe('response');
  });

  it('distinguishes opener/responder/overcaller facts and phase', () => {
    const opener = factsOf(['1C', 'P', '1H', 'P', '1S'], 'N');
    expect(opener.i_opened).toBe(true);
    expect(opener.my_first_call).toBe('1C');
    expect(opener.my_last_call).toBe('1S');
    expect(opener.my_suit).toBe('S');
    expect(opener.opp_high_level).toBe(0);
    expect(opener.highest_bid_by).toBe('ours');
    expect(opener.phase).toBe('later');

    const opp = factsOf(['1C', '1H', '1S'], 'E');
    expect(opp.my_last_call).toBe('1H');
    expect(opp.my_suit).toBe('H');
    expect(opp.opp_suit).toBe('S');
    expect(opp.highest_bid_by).toBe('theirs');
    expect(opp.opp_high_level).toBe(1);
  });

  it('handles NT/X/XX: suits ignore them, phase counts non-pass calls', () => {
    const f = factsOf(['1NT', 'X', 'XX', '2C', 'P', 'P', 'X'], 'N');
    expect(f.my_first_call).toBe('1NT');
    expect(f.my_suit).toBe('none');
    expect(f.partner_opened_suit).toBe('none');
    expect(f.highest_bid).toBe('2C');
    expect(f.highest_bid_suit).toBe('C');
    expect(f.phase).toBe('later');
  });

  it('evaluateWhen supports convention flags, all/any/not and new facts', () => {
    const f = factsOf(['1H', 'P', '2C'], 'N');
    const opts = { isConventionEnabled: (id: string) => id === 'two_over_one_gf', config: system.config };
    expect(evaluateWhen({ my_suit: 'H', phase: 'rebid', i_opened: true }, f, opts).ok).toBe(true);
    expect(evaluateWhen({ my_suit: 'H' }, f, opts).ok).toBe(true);
    expect(evaluateWhen({ my_suit: 'S' }, f, opts).ok).toBe(false);
    expect(evaluateWhen({ partner_opened: true }, f, opts).ok).toBe(false);
    expect(evaluateWhen({ convention_enabled: 'two_over_one_gf' }, f, opts).ok).toBe(true);
    expect(evaluateWhen({ convention_disabled: 'two_over_one_gf' }, f, opts).ok).toBe(false);
    expect(evaluateWhen({ all: [{ i_opened: true }, { not: { opp_suit: 'S' } }] }, f, opts).ok).toBe(true);
    expect(evaluateWhen({ any: [{ my_suit: 'H' }, { my_suit: 'S' }] }, f, opts).ok).toBe(true);
    expect(evaluateWhen({ any: [{ my_suit: 'D' }, { my_suit: 'C' }] }, f, opts).ok).toBe(false);
    expect(evaluateWhen({ not: { partner_last_call: '2D' } }, f, opts).ok).toBe(true);
  });

  it('when 失败原因用人话说明，不直接甩内部字段名', () => {
    const f = factsOf(['1C', 'P', '1S', 'P', '2H', 'P'], 'S');
    const last = evaluateWhen({ my_last_call: '2NT' }, f);
    expect(last.ok).toBe(false);
    expect(last.reason).toMatch(/上一口/);
    expect(last.reason).not.toMatch(/my_last_call/);
    expect(last.reason).toMatch(/1♠|1S/);
    expect(last.reason).toMatch(/2NT/);

    const side = evaluateWhen({ opening_side: 'theirs' }, f);
    expect(side.ok).toBe(false);
    expect(side.reason).toMatch(/开叫/);
    expect(side.reason).not.toMatch(/opening_side/);
    expect(side.reason).not.toMatch(/"ours"/);
  });

  it('已明确逼叫或逼局时，未到局且未被争叫应保持逼叫（D4/D31）', () => {
    const twoOverOne = factsOf(['1H', 'P', '2C', 'P'], 'N');
    expect(twoOverOne.game_force_active).toBe(true);
    expect(twoOverOne.forcing_active).toBe(true);

    const forcingNt = factsOf(['1H', 'P', '1NT', 'P'], 'N');
    expect(forcingNt.forcing_active).toBe(true);
    expect(forcingNt.game_force_active).toBe(false);

    const reverse = factsOf(['1C', 'P', '1S', 'P', '2H', 'P'], 'S');
    expect(reverse.forcing_active).toBe(true);

    const fourth = factsOf(['1C', 'P', '1S', 'P', '2H', 'P', '3D', 'P'], 'N');
    expect(fourth.forcing_active).toBe(true);

    const afterForcingNtReply = factsOf(['1H', 'P', '1NT', 'P', '2H', 'P'], 'S');
    expect(afterForcingNtReply.forcing_active).toBe(false);

    const interfered = factsOf(['1H', 'P', '2C', '2S'], 'S');
    expect(interfered.opponent_bid).toBe(true);
  });

  it('infers agreed suit from the auction when knowledge is empty (D4/D31)', () => {
    const hearts = factsOf(['P', 'P', '2C', 'P', '2D', 'P', '2H', 'P', '3H', 'P', '4NT', 'P', '5D', 'P'], 'S');
    expect(hearts.agreed_suit).toBe('H');
    const jacoby = factsOf(['1S', 'P', '2NT', 'P', '3C', 'P', '4NT', 'P'], 'N');
    expect(jacoby.agreed_suit).toBe('S');
    const raise = factsOf(['1H', 'P', '2H', 'P'], 'N');
    expect(raise.agreed_suit).toBe('H');
  });
});
