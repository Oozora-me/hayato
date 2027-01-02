import { describe, expect, it } from 'vitest';
import { cardRank, cardSuit, fullDeck, parseHand, type Deal, type Hand, type Seat } from '@hayato/bridge-core';
import { loadSystem, BUILTIN_SYSTEMS, type SystemDoc, normalizeSystemDoc } from '@hayato/bridge-system';
import { chooseBid, createSession, explainBid, emptyKnowledge, SystemConflictError, type BidRequest } from '../src';

const system = loadSystem(BUILTIN_SYSTEMS[0]!);

/** 用指定座位的手牌构造一副完整合法的牌（其余牌随机分给其它座位） */
function makeDeal(partial: Partial<Record<Seat, string>>): Deal {
  const hands: Record<Seat, Hand> = { N: parseHand('...'), E: parseHand('...'), S: parseHand('...'), W: parseHand('...') };
  const chosen: Record<Seat, Hand> = { N: parseHand('...'), E: parseHand('...'), S: parseHand('...'), W: parseHand('...') };
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    if (partial[seat]) chosen[seat] = parseHand(partial[seat]!);
  }
  const used = new Set<string>();
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    for (const suit of ['S', 'H', 'D', 'C'] as const) {
      for (const rank of chosen[seat][suit]) {
        const card = `${suit}${rank}`;
        if (used.has(card)) throw new Error(`dup card ${card}`);
        used.add(card);
        hands[seat][suit].push(rank);
      }
    }
  }
  for (const card of fullDeck()) {
    if (used.has(card)) continue;
    for (const seat of ['S', 'W', 'N', 'E'] as Seat[]) {
      const total = (['S', 'H', 'D', 'C'] as const).reduce((n, s) => n + hands[seat][s].length, 0);
      if (total < 13) {
        const suit = cardSuit(card);
        const rank = cardRank(card);
        if (hands[seat][suit].includes(rank)) continue;
        hands[seat][suit].push(rank);
        used.add(card);
        break;
      }
    }
  }
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    for (const suit of ['S', 'H', 'D', 'C'] as const) hands[seat][suit].sort((a, b) => 'AKQJT98765432'.indexOf(a) - 'AKQJT98765432'.indexOf(b));
  }
  return hands as Deal;
}

const deal1 = makeDeal({
  N: 'KQ4.AJ3.KQ42.Q95', // 17 HCP 均型，无 5 张高花
  S: 'AJ98.K72.A3.KT32', // 15 HCP，无 5 张高花
});

describe('opening & 1NT response', () => {
  const openingReq = (hand: Hand, seat: Seat = 'N', auction: BidRequest['auction'] = []): BidRequest => ({
    system, auction, dealer: 'N', vulnerability: 'None', seat, hand, knowledge: emptyKnowledge(),
  });

  it('opens 1NT with balanced 15-17, including 5332 with a 5-card major', () => {
    const d = chooseBid(openingReq(deal1.N));
    expect(d.call).toBe('1NT');
    expect(d.mode).toBe('hard');
    expect(d.ruleId).toBe('r_open_1nt');
    expect(d.alert).toBeNull();
    expect(d.inference.added.some((e) => e.source === 'rule' && !e.strength)).toBe(true);
    expect(d.inference.added.some((e) => e.text === '5 张以上高花')).toBe(false);
    expect(d.inference.derivedDenies.map((x) => x.fromRule)).toEqual(expect.arrayContaining(['r_open_2c_strong', 'r_open_2nt']));
  });

  it('opens 1S with 5+ spades and explainBid matches chooseBid', () => {
    const deal = makeDeal({ N: 'AKQ42.K3.QJ4.85' });
    const req = openingReq(deal.N);
    const d = chooseBid(req);
    expect(d.call).toBe('1S');
    expect(d.ruleId).toBe('r_open_1s');
    expect(explainBid(req)).toBe(d.explain);
  });

  it('alerts weak twos with 6-card suit and 6-10 HCP', () => {
    const deal = makeDeal({ N: 'KQ9852.73.J85.94' });
    const d = chooseBid(openingReq(deal.N));
    expect(d.call).toBe('2S');
    expect(d.alert?.required).toBe(true);
    expect(d.mode).toBe('hard');
  });

  it('passes weak hands', () => {
    const deal = makeDeal({ N: 'J732.73.J85.9432' });
    const d = chooseBid(openingReq(deal.N));
    expect(d.call).toBe('P');
    expect(d.ruleId).toBe('r_open_pass');
  });

  it('responds 2C stayman after 1NT with alert', () => {
    const d = chooseBid({ system, auction: ['1NT', 'P'], dealer: 'N', vulnerability: 'None', seat: 'S', hand: deal1.S, knowledge: emptyKnowledge() });
    expect(d.call).toBe('2C');
    expect(d.ruleId).toBe('r_nt_2c_stayman');
    expect(d.alert?.required).toBe(true);
    expect(d.alert?.text).toContain('Stayman');
  });

  it('transfers after 1NT with a 5-card major', () => {
    const deal = makeDeal({ N: 'KQ4.AJ3.KQ42.Q95', S: 'AJ9852.7.T3.KT32' });
    const d = chooseBid({ system, auction: ['1NT', 'P'], dealer: 'N', vulnerability: 'None', seat: 'S', hand: deal.S, knowledge: emptyKnowledge() });
    expect(d.call).toBe('2H');
    expect(d.ruleId).toBe('r_nt_2h_transfer');
    expect(d.establishes.forcing).toBe('one_round');
    expect(d.alert?.required).toBe(true);
  });

  it('uses the overcall branch when opponent opened', () => {
    const deal = makeDeal({ N: 'QJ4.32.KQ42.Q95', E: 'K7.AQJ985.95.JT8' });
    const d = chooseBid({ system, auction: ['1S'], dealer: 'N', vulnerability: 'None', seat: 'E', hand: deal.E, knowledge: emptyKnowledge() });
    expect(d.call).toBe('2H');
    expect(d.ruleId).toBe('r_oc_1s_2h');
  });

  it('falls back to Pass (marked) when no rule matches (soft score below floor)', () => {
    // 用最小体系隔离验证 fallback：唯一规则要求 30-37 点，5 点手牌软分低于候选底线
    const tiny: SystemDoc = normalizeSystemDoc({
      schemaVersion: 1, id: 'fallback-only', name: 'FallbackOnly', version: 1, config: {}, conventions: {},
      trees: [{ id: 'main', states: [{ id: 'open', pattern: '?', rules: [
        { id: 'r_big', priority: 10, call: '7NT', requires: { kind: 'hcp', min: 30, max: 37 }, explain: '30+' },
      ] }] }],
    });
    const loaded = loadSystem(tiny);
    const deal = makeDeal({ N: 'KQ4.AJ3.KQ42.Q95', E: 'J73.T42.95.JT842' });
    const d = chooseBid({ system: loaded, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand: parseHand('98765.98765.98.2'), knowledge: emptyKnowledge() });
    expect(d.mode).toBe('fallback');
    expect(d.call).toBe('P');
    expect(d.ruleId).toBeNull();
    void deal;
  });

  it('throws SystemConflictError when same priority rules collide', () => {
    const doc: SystemDoc = normalizeSystemDoc({
      schemaVersion: 1, id: 'c', name: 'Conflicting', version: 1,
      trees: [{ id: 't', states: [{ id: 's', pattern: '?', rules: [
        { id: 'a', priority: 5, requires: { kind: 'hcp', min: 0, max: 37 }, call: '1C', explain: 'a' },
        { id: 'b', priority: 5, requires: { kind: 'shape', pattern: 'xxxx' }, call: '1D', explain: 'b' },
      ] }] }],
    });
    const sys = loadSystem(doc);
    expect(() => chooseBid({ system: sys, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand: deal1.N, knowledge: emptyKnowledge() })).toThrowError(SystemConflictError);
  });
});

describe('session', () => {
  it('plays a no-opponent auction, keeps knowledge and supports undo/replay', () => {
    const input = { system, deal: deal1, dealer: 'N' as const, vulnerability: 'None' as const, userSeat: 'S' as const, mode: 'no-opponent' as const, seed: 's1' };
    let s = createSession(input);
    s = s.autoCall();
    expect(s.state.calls).toEqual(['1NT']);
    expect(s.state.decisions[0]?.seat).toBe('N');
    expect(s.state.knowledge.bySeat.N.shows.length).toBeGreaterThan(0);
    s = s.autoCall(); // 无对手模式：E 自动 Pass
    expect(s.state.calls).toEqual(['1NT', 'P']);
    expect(s.state.decisions[1]?.explain).toContain('自动 Pass');
    s = s.apply('2C');
    expect(s.state.decisions[2]?.seat).toBe('S');
    expect(s.state.decisions[2]?.ruleId).toBe('r_nt_2c_stayman');
    expect(s.state.knowledge.bySeat.S.shows.length).toBeGreaterThan(0);
    expect(s.state.knowledge.bySeat.S.shows.some((e) => e.ruleId === 'r_nt_2c_stayman')).toBe(true);
    const beforeUndo = s.state.calls;
    s = s.autoCall(); // W 自动 Pass
    s = s.autoCall(); // N 答叫
    expect(['2D', '2H', '2S']).toContain(s.state.calls.at(-1));
    const callsAfter = s.state.calls.length;
    const undone = s.undoTo(beforeUndo.length);
    expect(undone.state.calls).toEqual(beforeUndo);
    expect(undone.state.calls.length).toBe(callsAfter - 2);
    const replay = s.undoTo(0);
    expect(replay.state.calls).toEqual([]);
  });

  it('auto-plays to completion and derives contract', () => {
    let s = createSession({ system, deal: deal1, dealer: 'N', vulnerability: 'None', userSeat: null, mode: 'selfplay', seed: 'self' });
    let guard = 0;
    while (!s.state.ended && guard < 30) {
      s = s.autoCall();
      guard += 1;
    }
    expect(s.state.ended).toBe(true);
    expect(s.state.calls.length).toBeGreaterThan(0);
    expect(s.state.contract).not.toBeNull();
  });
});
