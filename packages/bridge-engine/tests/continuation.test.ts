import { describe, expect, it } from 'vitest';
import { auctionState, parseDealPbn, parseHand } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, computeCallFacts, resolveContext } from '@hayato/bridge-system';
import { chooseBid, createSession, emptyKnowledge, engineInternals } from '../src';
import { loadSystem } from '@hayato/bridge-system';

/**
 * 需求对应：D5/D31-D33（1m-1M-1NT 后续应叫完备性；用户实测 1D-P-1H-P-1NT 后 2H/3H 未定义）。
 * 以及约定默认开关/描述（Jacoby 2NT 是约定性加叫，不是问叫）。
 */
describe('1m-1M-1NT continuations (D5/D31)', () => {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);

  it('routes 1D-P-1H-P-1NT-P-? to the shared checkback state and defines responder calls', () => {
    const ctx = resolveContext(system, ['1D', 'P', '1H', 'P', '1NT', 'P'], 'N', 'S');
    expect(ctx?.state.id).toBe('checkback_1nt');
    const ids = ctx!.state.state.rules.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([
      'r_checkback_2h_signoff', 'r_checkback_3h_invite', 'r_checkback_4h_game',
      'r_checkback_2nt_invite', 'r_checkback_3nt_game',
    ]));
  });

  it('bids 3NT with 17 HCP and 5 hearts after 1D-1H-1NT (no undefined call), 2H is a near-miss not undefined', () => {
    // 用户截图手牌：Q985 AK763 KJ A3 = 17 HCP 5 张 ♥
    const hand = parseHand('Q985.AK763.KJ.A3');
    const d = chooseBid({
      system, auction: ['1D', 'P', '1H', 'P', '1NT', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand, knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_checkback_3nt_game');
    const h2 = d.candidates.find((c) => c.call === '2H' && c.ruleId === 'r_checkback_2h_signoff');
    expect(h2, '2♥ 应有规则定义（只是 17 点不满足 6-9 点条件）').toBeTruthy();
  });

  it('also applies to 1C-P-1S-P-1NT-P-? with spades', () => {
    const d = chooseBid({
      system, auction: ['1C', 'P', '1S', 'P', '1NT', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('AK763.Q98.KJ.A3'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3NT');
    expect(d.ruleId).toBe('r_checkback_3nt_game');
    expect(d.candidates.find((c) => c.call === '3S' && c.ruleId === 'r_checkback_3s_invite')).toBeTruthy();
  });

  it('opener does not pass partner negative double of an overcall (1C-1D-X-P / 1C-1S-X-P)', () => {
    // 开叫人 N：1C 开叫，E 1D 争叫，S 技术性/负加倍，W Pass；N 有 4 张 ♥ 应叫 1♥（不是 Pass 让 1Dx 成约）
    const d1 = chooseBid({
      system, auction: ['1C', '1D', 'X', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('KQ2.KQ32.A2.Q432'), knowledge: emptyKnowledge(),
    });
    expect(d1.call).not.toBe('P');
    expect(['1H', '2C', '1NT']).toContain(d1.call);
    expect(d1.mode).toBe('hard');
    // 1C-1S-X-P：开叫人同样不能 Pass 掉 1SX
    const d2 = chooseBid({
      system, auction: ['1C', '1S', 'X', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('KQ2.KQ32.A2.Q432'), knowledge: emptyKnowledge(),
    });
    expect(d2.call).not.toBe('P');
    expect(['2C', '2H', '1NT', '2NT']).toContain(d2.call);
  });

  it('responder escapes the doubling pass-out after opener reopening double (1D-1H-P-P-X-P)', () => {
    // S 首轮 Pass，N 重开叫加倍，E Pass 后 S 不能再次 Pass 让 1HX 成为最终定约（除非有罚放牌）
    const d = chooseBid({
      system, auction: ['1D', '1H', 'P', 'P', 'X', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('Q432.2.KJ32.Q432'), knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('overcalls a major after opponent opens and raises (1S-P-2S -> 3H with 6 hearts)', () => {
    const d = chooseBid({
      system, auction: ['1S', 'P', '2S'], dealer: 'W', vulnerability: 'None',
      seat: 'S', hand: parseHand('T.AKT763.K87.KT9'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3H');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_opp_raise_h');
  });

  it('2C strong auction: 4NT after 4S is keycard, 5C reply, 6S signoff, partner must Pass (not 6NT)', () => {
    // 用户截图：S 持 AKQ7 AKQ A83 732，2C-2D-2NT-3C-3S-4S 后 4NT 应为关键张问叫，后续不能乱叫
    const deal = parseDealPbn('N:5432.432.KJ2.QJ54 J96.J76.QT9.K98 AKQ7.AKQ.A83.732 T8.T985.7654.AT').deal;
    let s = createSession({ system, deal, dealer: 'N', vulnerability: 'None', userSeat: 'S', mode: 'no-opponent', seed: '2c-4nt-regression' });
    const seq = ['2C', '2NT', '3S', '4NT', '6S'];
    for (const call of seq) {
      let guard = 0;
      while (!s.state.ended && auctionState(s.state.calls, 'N').turn !== 'S' && guard < 12) { s = s.autoCall(); guard += 1; }
      if (s.state.ended) break;
      s = s.apply(call as any);
    }
    let guard = 0;
    while (!s.state.ended && guard < 8) { s = s.autoCall(); guard += 1; }
    const s4nt = s.state.decisions.find((d) => d.call === '4NT');
    expect(s4nt?.alert?.required).toBe(true);
    expect(['blackwood', 'rkcb']).toContain(s4nt?.establishes.asking?.convention);
    // 最终停在 6S，N 在 6S 后必须 Pass；不能出现 6NT
    expect(s.state.ended).toBe(true);
    expect(s.state.calls).not.toContain('6NT');
    const nDecisions = s.state.decisions.filter((d) => d.seat === 'N');
    const lastN = nDecisions[nDecisions.length - 1];
    expect(lastN?.call).toBe('P');
    expect(s.state.contract?.denom).toBe('S');
    expect(s.state.contract?.level).toBe(6);
  });

  it('does not let unresolved action rules pollute Pass candidates in a GF auction (user screenshot)', () => {
    const k = emptyKnowledge();
    k.bySeat.S.establishes = { forcing: 'game', gameForce: true, asking: null };
    const d = chooseBid({
      system, auction: ['P', 'P', '2C', 'P', '2D', 'P', '2NT', 'P', '3C', 'P', '3S', 'P', '4S', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('AKQ7.AKQ.A83.732'), knowledge: k,
    });
    expect(d.call).toBe('4NT');
    expect(d.ruleId).toBe('r_gen_gf_4nt_bw_after_game');
    const passEntries = d.candidates.filter((c) => c.call === 'P' && !c.placeholder);
    expect(passEntries.some((c) => c.hardMatch)).toBe(true);
    const placeholders = d.candidates.filter((c) => c.placeholder);
    expect(placeholders.length).toBeGreaterThan(0);
    expect(placeholders.every((c) => c.exclusion?.stage === 'when' || c.exclusion?.stage === 'action')).toBe(true);
  });

  it('simple raise continuation: 1S-P-2S-P -> 3H game try with 13 HCP and 4 hearts (user screenshot)', () => {
    const d = chooseBid({
      system, auction: ['P', 'P', '1S', 'P', '2S', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('AT643.AQ93.J3.K7'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3H');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_rebid_1s_2s_3h_try');
    expect(d.explain).toMatch(/长套进局试探|邀请进局/);
    const pass = d.candidates.find((c) => c.call === 'P' && c.ruleId === 'r_rebid_1s_2s_pass');
    expect(pass?.hardMatch).toBe(true);
  });

  it('1D-P-2C is 2/1 GF showing 13+; a 13 HCP 5-card club hand hard-matches (D4/D31)', () => {
    const rule = system.rulesById.get('r_1d_2c')?.rule;
    expect(rule?.requires).toMatchObject({ kind: 'and' });
    expect(JSON.stringify(rule?.requires)).toMatch(/"min":13/);
    expect(JSON.stringify(rule?.shows)).toMatch(/"min":13/);
    expect(rule?.alert?.text ?? '').toMatch(/13/);
    expect(rule?.alert?.text ?? '').not.toMatch(/12 点/);

    const d = chooseBid({
      system, auction: ['1D', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('K2.J63.A87.AK875'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('2C');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_1d_2c');
    expect(d.establishes.gameForce).toBe(true);
  });

  it('12 HCP 6 clubs over 1D does not soft-bid 1H with only 3 hearts (D5/D35)', () => {
    const d = chooseBid({
      system, auction: ['1D', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('4.J63.A87.AK8754'), knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('1H');
    expect(d.ruleId).not.toBe('r_1d_1h');
    expect(d.call).toBe('3C');
    expect(d.ruleId).toBe('r_1d_3c_inv');
  });

  it('opener accepts 1D-3C invitation with 16 HCP by bidding 3NT (D5/D31)', () => {
    const d = chooseBid({
      system, auction: ['1D', 'P', '3C', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AQ3.K32.KQJ984.2'), knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('3NT');
    expect(d.mode).toBe('hard');
  });

  it('engine does not treat 12 HCP as a hard 2/1; the bid itself still means 13+ (D4)', () => {
    const d = chooseBid({
      system, auction: ['1D', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('42.J63.A87.AK875'), knowledge: emptyKnowledge(),
    });
    expect(d.ruleId).not.toBe('r_1d_2c');
    expect(d.mode === 'hard' && d.ruleId === 'r_1d_2c').toBe(false);
  });

  it('user 2C below the 13 HCP agreement is still interpreted as normal 2/1 for partner (D4/D19)', () => {
    const hand = parseHand('42.J63.A87.KQ87'); // 10 HCP, 4 clubs
    const input = { deal: { S: hand } as any, dealer: 'N', engineConfig: {} } as any;
    const dec = engineInternals.buildUserDecision(input, system, ['1D', 'P'], 'S', '2C', emptyKnowledge());
    expect(dec.mode).toBe('user');
    expect(dec.ruleId).toBe('r_1d_2c');
    expect(dec.modeDetail?.gap).toBe('outside-rule');
    expect(dec.establishes.gameForce).toBe(true);
    expect(dec.explain).toMatch(/手牌条件偏差/);
    expect(dec.alert?.required).toBe(true);
    const shown = dec.inference.added.find((e) => e.source === 'rule' && !e.strength);
    expect(JSON.stringify(shown?.constraint)).toMatch(/"min":13/);
    expect(JSON.stringify(shown?.constraint)).not.toMatch(/"min":12/);
  });

  it('after 1C-1S-2H reverse, 3D fourth-suit is defined and responder does not pass (D5/D31)', () => {
    const ctx = resolveContext(system, ['1C', 'P', '1S', 'P', '2H', 'P'], 'N', 'S');
    expect(ctx?.state.id).toBe('cont_1c_1s_2h');
    const ids = ctx!.state.state.rules.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([
      'r_c_1c_1s_2h_3d', 'r_c_1c_1s_2h_3h', 'r_c_1c_1s_2h_2nt', 'r_c_1c_1s_2h_3c',
    ]));
    expect(ids.some((id) => id.endsWith('_pass'))).toBe(false);

    const shot = chooseBid({
      system, auction: ['1C', 'P', '1S', 'P', '2H', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('KQT3.J85.853.K96'), knowledge: emptyKnowledge(),
    });
    expect(shot.call).not.toBe('P');
    expect(shot.mode).toBe('hard');
    const shotFourth = shot.candidates.find((c) => c.call === '3D' && c.ruleId === 'r_c_1c_1s_2h_3d');
    expect(shotFourth?.hardMatch || shotFourth?.status === 'selected').toBe(true);

    const fourth = chooseBid({
      system, auction: ['1C', 'P', '1S', 'P', '2H', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'S', hand: parseHand('KQ32.85.KJ3.K96'), knowledge: emptyKnowledge(),
    });
    expect(fourth.call).toBe('3D');
    expect(fourth.ruleId).toBe('r_c_1c_1s_2h_3d');
  });

  it('after fourth-suit 3D over the 2H reverse, opener rebids a discussed call (D5/D31)', () => {
    const ctx = resolveContext(system, ['1C', 'P', '1S', 'P', '2H', 'P', '3D', 'P'], 'N', 'N');
    expect(ctx?.state.id).toBe('cont_1c_1s_2h_3d');
    const d = chooseBid({
      system, auction: ['1C', 'P', '1S', 'P', '2H', 'P', '3D', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('A2.KQ85.A3.KQJ85'), knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('P');
    expect(d.mode).toBe('hard');
  });

  it('逼叫性 1NT 后开叫人未到局不得 Pass（D5/D31）', () => {
    const facts = computeCallFacts({ auction: ['1H', 'P', '1NT', 'P'], dealer: 'N', seat: 'N', system });
    expect(facts.forcing_active).toBe(true);
    const d = chooseBid({
      system, auction: ['1H', 'P', '1NT', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: parseHand('AK432.QJ3.Q54.32'), knowledge: emptyKnowledge(),
    });
    expect(d.call).not.toBe('P');
  });

  it('三阶/四阶阻击开叫有应叫局面，规则图能接到后续（D9/D11）', () => {
    const three = resolveContext(system, ['3H', 'P'], 'N', 'S');
    expect(three?.state.id).toBe('gen_preempt_advancer');
    const four = resolveContext(system, ['4H', 'P'], 'N', 'S');
    expect(four?.state.id).toBe('gen_preempt_advancer');
    const opening = BUILTIN_SYSTEMS[0]!.trees[0]!.states.find((s) => s.id === 'st_opening');
    expect(opening?.rules.find((r) => r.id === 'r_open_3h_preempt')?.children).toEqual(['gen_preempt_advancer']);
    expect(opening?.rules.find((r) => r.id === 'r_open_4h_preempt')?.children).toEqual(['gen_preempt_advancer']);
  });

  it('Jacoby 2NT is enabled by default and described as a forcing raise (not an asking bid)', () => {
    const doc = BUILTIN_SYSTEMS[0]!;
    expect(doc.conventions.jacoby_2nt?.enabled).toBe(true);
    expect(doc.conventions.jacoby_2nt?.description ?? '').not.toMatch(/问叫/);
    expect(doc.conventions.jacoby_2nt?.description ?? '').toMatch(/加叫|进局逼叫|逼叫到局/);
  });

  it('一阶开叫 12+：11 点 5 张黑桃 Pass，12 点开叫 1♠（D4/D31）', () => {
    const eleven = parseHand('KQJ75.Q42.K32.54'); // 11 HCP, 5♠
    const twelve = parseHand('KQJ75.Q42.A32.54'); // 12 HCP, 5♠
    const low = chooseBid({
      system, auction: [], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: eleven, knowledge: emptyKnowledge(),
    });
    expect(low.call).toBe('P');
    expect(low.mode).toBe('hard');
    expect(low.ruleId).toBe('r_open_pass');
    const ok = chooseBid({
      system, auction: [], dealer: 'N', vulnerability: 'None',
      seat: 'N', hand: twelve, knowledge: emptyKnowledge(),
    });
    expect(ok.call).toBe('1S');
    expect(ok.mode).toBe('hard');
    expect(ok.ruleId).toBe('r_open_1s');
    const shown = ok.inference.added.find((e) => e.source === 'rule' && !e.strength);
    expect(JSON.stringify(shown?.constraint)).toMatch(/"min":12/);
    // 第四家（三家 Pass 后）11 点也不再轻开叫
    const fourth = chooseBid({
      system, auction: ['P', 'P', 'P'], dealer: 'N', vulnerability: 'None',
      seat: 'W', hand: eleven, knowledge: emptyKnowledge(),
    });
    expect(fourth.call).toBe('P');
  });

  it('用户 11 点开叫 1♠ 仍按开叫含义 12+ 向同伴传播（D4/D19）', () => {
    const eleven = parseHand('KQJ75.Q42.K32.54');
    const dec = engineInternals.buildUserDecision(
      { deal: { N: eleven } as any, dealer: 'N', engineConfig: {} } as any,
      system, [], 'N', '1S', emptyKnowledge(),
    );
    expect(dec.mode).toBe('user');
    expect(dec.modeDetail?.gap).toBe('outside-rule');
    const shown = dec.inference.added.find((e) => e.source === 'rule' && !e.strength);
    expect(JSON.stringify(shown?.constraint)).toMatch(/"min":12/);
    expect(JSON.stringify(shown?.constraint)).not.toMatch(/"min":11/);
  });
});
