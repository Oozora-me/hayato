import { describe, expect, it } from 'vitest';
import { parseHand, type Deal } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, computeCallFacts, loadSystem, normalizeSystemDoc } from '@hayato/bridge-system';
import { chooseBid, createSession, emptyKnowledge, inferCallMeaning, inferCallSemantics, semanticKeycardReply } from '../src';

/**
 * 需求对应：D5 / D31-D33（4NT 关键张问叫/答叫识别、语义推断层）；用户实测：
 * 1NT-P-2C-P-2H-P-4NT 在规则中应有定义（Blackwood/RKCB 均可），且同伴不能 Pass 掉 4NT。
 */
const system = loadSystem(BUILTIN_SYSTEMS[0]!);
const rkcbOn = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: { rkcb: true } } });

// 用户截图牌局（N 1NT 均型 15 点 4 张 ♥；S 8 点 5 张 ♥ 4 张 ♠）
const DEAL: Deal = {
  N: parseHand('A32.KQ52.KQ7.J32'),
  E: parseHand('QJ9.J43.9865.T96'),
  S: parseHand('K754.T9876.AJT.5'),
  W: parseHand('T86.A.432.AKQ874'),
};
const PREFIX = ['1NT', 'P', '2C', 'P', '2H', 'P'] as const;

describe('4NT after Stayman 2M: keycard ask & reply (D5/D31)', () => {
  it('recognizes 4NT with 8 HCP and 5-card heart fit (Blackwood when rkcb off, RKCB when on)', () => {
    const facts = computeCallFacts({ auction: [...PREFIX], dealer: 'N', seat: 'S', system });
    expect(facts.partner_suit).toBe('H');
    const bw = chooseBid({
      system, auction: [...PREFIX], dealer: 'N', vulnerability: 'None', seat: 'S', hand: DEAL.S, knowledge: emptyKnowledge(),
    });
    // 引擎默认选 3♥ 邀请（priority 更高），但 4NT 必须是“有定义的硬命中候选”
    const c4 = bw.candidates.find((c) => c.call === '4NT' && c.hardMatch);
    expect(c4?.ruleId).toBe('r_stayman_cont_4nt_bw_h');

    const rkcb = chooseBid({
      system: rkcbOn, auction: [...PREFIX], dealer: 'N', vulnerability: 'None', seat: 'S', hand: DEAL.S, knowledge: emptyKnowledge(),
    });
    expect(rkcb.candidates.find((c) => c.call === '4NT' && c.hardMatch)?.ruleId).toBe('r_stayman_cont_4nt_rkc_h');
  });

  it('replies to 4NT by Blackwood aces and places in agreed hearts; 4NT is never passed out', () => {
    let s = createSession({ system, deal: DEAL, dealer: 'N', vulnerability: 'None', userSeat: 'S', mode: 'no-opponent', seed: 'keycard-flow' });
    s = s.autoCall(); // N 1NT
    s = s.autoCall(); // E P
    s = s.apply('2C'); // S Stayman
    s = s.autoCall(); // W P
    s = s.autoCall(); // N 2H
    s = s.autoCall(); // E P
    const ask = s.apply('4NT');
    const askDec = ask.state.decisions[ask.state.decisions.length - 1]!;
    expect(askDec.call).toBe('4NT');
    expect(askDec.establishes.asking?.convention).toBe('blackwood');
    expect(askDec.establishes.agreedSuit).toBe('H');
    expect(askDec.ruleId).toBe('r_stayman_cont_4nt_bw_h');
    s = ask;
    s = s.autoCall(); // W P
    const replyTurn = s.autoCall(); // N answers (1 ace -> 5D)
    const reply = replyTurn.state.decisions[replyTurn.state.decisions.length - 1]!;
    expect(reply.seat).toBe('N');
    expect(reply.call).toBe('5D');
    expect(reply.mode).toBe('hard');
    expect(reply.alert?.text).toContain('Blackwood');
    s = replyTurn;
    s = s.autoCall(); // E P
    // 轮到 S（玩家席）：用同一知识上下文验证落位决策（引擎在 S 为引擎席时同样走这些规则）
    const place = chooseBid({
      system, auction: [...s.state.calls], dealer: 'N', vulnerability: 'None', seat: 'S', hand: DEAL.S,
      knowledge: s.state.knowledge,
    });
    expect(place.seat).toBe('S');
    expect(place.call).toBe('5H');
    expect(place.ruleId).toBe('r_place_5_agreed_d');
    expect(s.state.calls.slice(-4)).toEqual(['4NT', 'P', '5D', 'P']);
  });

  it('RKCB answers by 1430 (keycards incl trump K, trump Q) when rkcb enabled', () => {
    const k = emptyKnowledge();
    k.bySeat.S.establishes = { forcing: 'game', gameForce: true, asking: { convention: 'rkcb', by: 'S', startCallIndex: 6 }, agreedSuit: 'H' };
    const d = chooseBid({
      system: rkcbOn, auction: [...PREFIX, '4NT', 'P'], dealer: 'N', vulnerability: 'None', seat: 'N', hand: DEAL.N, knowledge: k,
    });
    // N: SA + HK + HQ = 2 keycards with trump Q -> 5S
    expect(d.call).toBe('5S');
    expect(d.ruleId).toBe('r_kc_rkcb_H_5s');
    expect(d.alert?.text).toContain('RKCB');
  });

  it('semantic inference explains 4NT even when no rule matched; semantic reply acts as safety net', () => {
    const facts = { partner_suit: 'H', agreed_suit: 'none', opponent_bid: true, unbid_suits: [], opp_suit: 'none', asking_pending: false } as any;
    const bw = inferCallSemantics({ call: '4NT', facts, rkcbEnabled: false });
    expect(bw.category).toBe('keycard_ask');
    expect(bw.text).toContain('Blackwood');
    expect(bw.establishes).toMatchObject({ asking: 'blackwood', agreedSuit: 'H' });
    const rkcb = inferCallSemantics({ call: '4NT', facts, rkcbEnabled: true });
    expect(rkcb.text).toContain('RKCB');
    const quant = inferCallSemantics({ call: '4NT', facts: { ...facts, partner_suit: 'none' }, rkcbEnabled: false });
    expect(quant.category).toBe('quantitative_4nt');

    const asking = { asking_pending: true, asking_convention: 'blackwood', agreed_suit: 'H' } as any;
    expect(semanticKeycardReply(DEAL.N, asking)?.call).toBe('5D'); // 1 ace
    expect(semanticKeycardReply(DEAL.S, asking)?.call).toBe('5D'); // 1 ace (♦A)
    expect(semanticKeycardReply(parseHand('A32.AQ52.KQ7.J32'), asking)?.call).toBe('5H'); // 2 aces
    const rkAsk = { asking_pending: true, asking_convention: 'rkcb', agreed_suit: 'H' } as any;
    expect(semanticKeycardReply(DEAL.N, rkAsk)?.call).toBe('5S'); // SA+HK, with HQ
  });

  it('inferCallMeaning derives facts from auction/knowledge for UI pre-check', () => {
    const m = inferCallMeaning({ system, auction: [...PREFIX], dealer: 'N', seat: 'S', knowledge: emptyKnowledge() }, '4NT');
    expect(m.category).toBe('keycard_ask');
    expect(m.text).toContain('Blackwood');
    const r = inferCallMeaning({ system: rkcbOn, auction: [...PREFIX], dealer: 'N', seat: 'S', knowledge: emptyKnowledge() }, '4NT');
    expect(r.text).toContain('RKCB');
  });

  it('semantic fallback answers 4NT even when the system has no reply rules at all', () => {
    const tiny = loadSystem(normalizeSystemDoc({
      schemaVersion: 1, id: 'tiny-ask', name: 'Tiny', version: 1, config: {}, conventions: {},
      trees: [{ id: 'm', states: [
        { id: 'open', pattern: '1NT - P - 2C - P - 2H - P - ?', rules: [{ id: 'r', priority: 10, call: 'P', explain: 'x' }] },
      ] }],
    }));
    const k = emptyKnowledge();
    k.bySeat.S.establishes = { forcing: 'game', gameForce: true, asking: { convention: 'blackwood', by: 'S', startCallIndex: 6 }, agreedSuit: 'H' };
    k.bySeat.S.establishes.asking = { convention: 'blackwood', by: 'S', startCallIndex: 6 };
    const d = chooseBid({ system: tiny, auction: [...PREFIX, '4NT', 'P'], dealer: 'N', vulnerability: 'None', seat: 'N', hand: DEAL.N, knowledge: k });
    expect(d.mode).toBe('semantic');
    expect(d.call).toBe('5D');
    expect(d.semanticInference?.category).toBe('keycard_reply');
  });
});
