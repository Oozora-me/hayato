import { describe, expect, it } from 'vitest';
import { legalCalls, parseHand, type Call, type Seat } from '@hayato/bridge-core';
import { loadSystem, BUILTIN_SYSTEMS, type LoadedSystem } from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge, type BidRequest } from '../src';

const OPTIONAL = { splinter: true, jacoby_2nt: true, ogust: true, two_way_checkback: true, rkcb: true };
const system = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: OPTIONAL } });

function bid(systemToUse: LoadedSystem, seat: Seat, hand: string, auction: Call[], dealer: Seat = 'N') {
  const req: BidRequest = {
    system: systemToUse,
    auction,
    dealer,
    vulnerability: 'None',
    seat,
    hand: parseHand(hand),
    knowledge: emptyKnowledge(),
  };
  return chooseBid(req);
}

describe('扩充后的 2/1GF 延续与约定叫', () => {
  it('弱二开叫接受 6 张以上（与模板 6+ 一致），同伴加叫后 4♥/4♠ 有定义', () => {
    // 7 张红心 9 点：2♥（不再因 max=6 被排除）
    const open = bid(system, 'S', 'J7.AKJT865.T84.9', [], 'S');
    expect(open.call).toBe('2H');
    expect(open.ruleId).toBe('r_open_2h_weak');
    expect(open.alert?.required).toBe(true);

    const cont = bid(system, 'S', 'J7.AKJT865.T84.9', ['2H', 'P', '3H', 'P'], 'S');
    expect(cont.call).toBe('4H');
    expect(cont.ruleId).toBe('r_w2_2h_3h_4h');

    const contS = bid(system, 'S', 'KQ9852.73.J85.94', ['2S', 'P', '3S', 'P'], 'S');
    expect(contS.call).toBe('4S');
    expect(contS.ruleId).toBe('r_w2_2s_3s_4s');

    // 简单加叫后续：1♥-2♥ 后开叫人 3♥ 邀请 / Pass
    const invite = bid(system, 'N', 'AQ52.KQJ952.A4.2', ['1H', 'P', '2H', 'P']);
    expect(invite.call).toBe('3H');
    expect(invite.ruleId).toBe('r_c_1h_2h_3h');
  });

  it('默认约定叫：基础 8 项 + Jacoby 2NT + Blackwood 启用，Splinter/Ogust/双路重询/RKCB 默认关闭', () => {
    const loaded = loadSystem(BUILTIN_SYSTEMS[0]!);
    for (const id of ['stayman', 'jacoby_transfers', 'forcing_1nt', 'two_over_one_gf', 'weak_two', 'strong_two_club', 'preempt', 'negative_double', 'jacoby_2nt', 'blackwood']) {
      expect(loaded.isConventionEnabled(id), id).toBe(true);
    }
    for (const id of ['splinter', 'ogust', 'two_way_checkback', 'rkcb']) {
      expect(loaded.isConventionEnabled(id), id).toBe(false);
    }
  });

  it('顺叫 / 逆叫 / 跳新花 / 新争叫', () => {
    // 1C - P - 1H - P - 1S（顺叫）
    const shun = bid(system, 'N', 'QJ5432.K2.Q32.A2', ['1C', 'P', '1H', 'P']);
    expect(shun.call).toBe('1S');
    expect(shun.ruleId).toBe('r_rebid_1c_1m_1s');

    // 1D - P - 1H - P - 2S（逆叫，16+，逼叫一轮）
    const reverse = bid(system, 'N', 'AQ32.K2.AQJ84.32', ['1D', 'P', '1H', 'P']);
    expect(reverse.call).toBe('2S');
    expect(reverse.ruleId).toBe('r_rebid_1d_1m_2s_reverse');
    expect(reverse.establishes.forcing).toBe('one_round');

    // 1D - P - 1H - P - 3C（跳新花，逼叫到局）
    const jumpShift = bid(system, 'N', 'A.K2.AQJ84.KQJ32', ['1D', 'P', '1H', 'P']);
    expect(jumpShift.call).toBe('3C');
    expect(jumpShift.ruleId).toBe('r_rebid_1d_1m_3c_jump');
    expect(jumpShift.establishes.gameForce).toBe(true);

    // 对方 1D 开叫后 1S 一阶争叫
    const overcall = bid(system, 'E', 'KQJ32.K2.A32.432', ['1D']);
    expect(overcall.call).toBe('1S');
    expect(overcall.ruleId).toBe('r_oc_1d_s');
  });

  it('1♦ 开叫后 2♣ 应叫存在，且开叫人再叫有定义（不再体系未定义）', () => {
    const south = bid(system, 'S', 'K32.AQJ.32.KQJT9', ['1D', 'P']);
    expect(south.call).toBe('2C');
    expect(south.ruleId).toBe('r_1d_2c');
    expect(south.mode).toBe('hard');

    const north = bid(system, 'N', 'K32.K32.AQJ984.2', ['1D', 'P', '2C', 'P']);
    expect(north.call).toBe('2D');
    expect(north.ruleId).toBe('r_rebid_1d_2x_2d');
    expect(north.mode).toBe('hard');
  });

  it('1NT 应叫后开叫人再叫有定义', () => {
    const north = bid(system, 'N', 'K32.K32.AQJ984.2', ['1D', 'P', '1NT', 'P']);
    expect(north.call).toBe('2D');
    expect(north.ruleId).toBe('r_rebid_1d_1nt_2d');
  });

  it('Splinter：1♠-P-4♣ 显示单缺并带 Alert，停用该约定叫后不再叫 4♣', () => {
    const hand = 'QJ32.KJ32.A32.2';
    const d = bid(system, 'S', hand, ['1S', 'P']);
    expect(d.call).toBe('4C');
    expect(d.ruleId).toBe('r_1s_splinter_4c');
    expect(d.alert?.required).toBe(true);
    expect(d.establishes.forcing).toBe('game');

    const noSplinter = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: { splinter: false } } });
    const d2 = bid(noSplinter, 'S', hand, ['1S', 'P']);
    expect(d2.call).not.toBe('4C');
  });

  it('Jacoby 2NT：1♠-P-2NT 命中 r_1s_jacoby_2nt 且开叫人答叫状态存在', () => {
    const d = bid(system, 'S', 'QJ32.KJ32.AQ2.32', ['1S', 'P']);
    expect(d.call).toBe('2NT');
    expect(d.ruleId).toBe('r_1s_jacoby_2nt');
    expect(d.alert?.required).toBe(true);

    const reply = bid(system, 'N', 'KQJ42.K3.QJ4.853', ['1S', 'P', '2NT', 'P']);
    // D34: a minimum without shortage signs off; extra values leave room for controls.
    expect(reply.call).toBe('4S');
    expect(reply.ruleId).toBe('r_jacoby_1s_4s');
    expect(bid(system, 'N', 'AKJ42.K3.AJ4.853', ['1S', 'P', '2NT', 'P']).call).toBe('3S');
  });

  it('RKCB：1♠-P-4NT 关键张问叫与答叫 5♣/5♦/5♥/5♠', () => {
    // Jacoby 2NT 开启时 13+ 且 4 张以上支持优先走 2NT；直接 4NT 需在 Jacoby 关闭时使用
    const noJacoby = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: { ...OPTIONAL, jacoby_2nt: false } } });
    const ask = bid(noJacoby, 'S', 'AKQJ2.KQ2.AQ2.32', ['1S', 'P']);
    expect(ask.call).toBe('4NT');
    expect(ask.ruleId).toBe('r_1s_rkcb_4nt');
    expect(ask.alert?.required).toBe(true);

    const reply1 = bid(system, 'N', 'KQ9842.32.KJ4.32', ['1S', 'P', '4NT', 'P']);
    expect(reply1.ruleId).toBe('r_rkcb_1s_5c');
    expect(reply1.call).toBe('5C');

    const reply3 = bid(system, 'N', 'AKQ842.A2.KJ4.32', ['1S', 'P', '4NT', 'P']);
    expect(reply3.ruleId).toBe('r_rkcb_1s_5d');
    expect(reply3.call).toBe('5D');

    const reply2q = bid(system, 'N', 'AQ842.AQ2.42.432', ['1S', 'P', '4NT', 'P']);
    expect(reply2q.ruleId).toBe('r_rkcb_1s_5s');
    expect(reply2q.call).toBe('5S');
  });

  it('Ogust：弱二 2♠ 后 2NT 问叫，开叫人按牌力/套质量答叫', () => {
    const ask = bid(system, 'S', 'A4.KJ6.Q32.AJ42', ['2S', 'P']);
    expect(ask.call).toBe('2NT');
    expect(ask.ruleId).toBe('r_2s_2nt_ogust');
    expect(ask.alert?.required).toBe(true);

    const lowBad = bid(system, 'N', 'QJ9852.73.Q85.J4', ['2S', 'P', '2NT', 'P']);
    expect(lowBad.call).toBe('3C');
    expect(lowBad.ruleId).toBe('r_ogust_3c');
  });

  it('双路重询：1♦-P-1♥-P-1NT-P-? 2♦ 进局逼叫、2♣ 弱 relay', () => {
    const gf = bid(system, 'S', 'QJ32.KQ2.32.KJ32', ['1D', 'P', '1H', 'P', '1NT', 'P']);
    expect(gf.call).toBe('2D');
    expect(gf.ruleId).toBe('r_checkback_2d_gf');
    expect(gf.alert?.required).toBe(true);

    // 低限弱牌走 2♣ relay
    const weak = bid(system, 'S', 'QJ32.432.32.KJ32', ['1D', 'P', '1H', 'P', '1NT', 'P']);
    expect(weak.call).toBe('2C');
    expect(weak.ruleId).toBe('r_checkback_2c_relay');
  });

  it('负加倍：1C 开叫、对方 1S 争叫后 8-11 点 4 张红心加倍', () => {
    const d = bid(system, 'S', 'Q32.KJ32.A32.432', ['1C', '1S']);
    expect(d.call).toBe('X');
    expect(d.ruleId).toBe('r_comp_1c_1s_negx');
    expect(d.alert?.required).toBe(true);
  });
  it('弱二开叫后同伴 5-5 双套：按高花优先确定叫品，不抛 SystemConflictError（Step 0-3）', () => {
    const d = bid(system, 'S', 'AQ952.KQ432.32.2', ['2D', 'P'], 'N');
    expect(d.call).toBe('3S');
    expect(d.ruleId).toBe('r_2d_new_s');

    const dh = bid(system, 'S', 'AQ952.2.KQ432.32', ['2H', 'P'], 'N');
    expect(dh.call).toBe('3S');
    expect(dh.ruleId).toBe('r_2h_new_s');

    const ds = bid(system, 'S', '.KQ432.AQ952.32', ['2S', 'P'], 'N');
    expect(ds.call).toBe('3H');
    expect(ds.ruleId).toBe('r_2s_new_h');
  });

  it('rebid 分支守卫：1D-P-2H-P 后不给非法 2D；同伴 2C 时均型低限走 2NT（Step 0-4）', () => {
    const sixDiamonds = bid(system, 'N', 'K2.432.AKQ432.32', ['1D', 'P', '2H', 'P'], 'N');
    expect(legalCalls(['1D', 'P', '2H', 'P'], 'N')).toContain(sixDiamonds.call);
    expect(sixDiamonds.ruleId).not.toBe('r_rebid_1d_2x_2d');
    expect(sixDiamonds.call).not.toBe('2D');

    const balanced = 'K32.K32.AQ43.432'; // 12 点 2-3-5-3 均型
    const after2c = bid(system, 'N', balanced, ['1D', 'P', '2C', 'P'], 'N');
    expect(after2c.call).toBe('2NT');
    expect(after2c.ruleId).toBe('r_rebid_1d_2x_2nt');

    const after2h = bid(system, 'N', balanced, ['1D', 'P', '2H', 'P'], 'N');
    expect(legalCalls(['1D', 'P', '2H', 'P'], 'N')).toContain(after2h.call);
    expect(after2h.call).not.toBe('2D');
  });

});
