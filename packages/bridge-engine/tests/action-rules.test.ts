import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import { loadSystem, normalizeSystemDoc } from '@hayato/bridge-system';
import type { Call, SystemDoc } from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge, resolveAction } from '../src';

/**
 * 需求对应：D5 / D31-D33（规则引擎上下文动作与可解释）；设计 08 §3.3 action DSL。
 */
const rule = (id: string, extra: Record<string, unknown>) => ({ id, priority: 10, explain: id, ...extra });
const doc = (states: unknown[], extra: Record<string, unknown> = {}): SystemDoc => normalizeSystemDoc({
  schemaVersion: 1, id: 't', name: 'T', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states }], ...extra,
});

const ask = (systemDoc: SystemDoc, seat: 'N' | 'E' | 'S' | 'W', auction: Call[], hand: string, config?: object) =>
  chooseBid({
    system: loadSystem(systemDoc), auction, dealer: 'N', vulnerability: 'None', seat,
    hand: parseHand(hand), knowledge: emptyKnowledge(), ...(config ? { config } : {}),
  });

describe('action DSL resolution (D5/D31)', () => {
  it('raise(partner_suit, level) resolves to the cheapest legal level of partner suit and renders placeholders', () => {
    const d = doc([
      {
        id: 'gen', pattern: '... - ?', priority: 1,
        rules: [rule('r_raise', {
          action: { kind: 'raise', target: 'partner_suit', level: 4 },
          requires: { kind: 'hcp', min: 13, max: 30 },
          explain: '加叫同伴 {suit} 到 {level} 阶：{call}',
          alert: { required: true, text: '加叫到局' },
        })],
      },
    ]);
    // 1H - P，S 是应叫人，同伴开叫 1H → 4H
    const dec = ask(d, 'S', ['1H', 'P'], 'AKQ2.KQ2.A432.32');
    expect(dec.call).toBe('4H');
    expect(dec.mode).toBe('hard');
    expect(dec.ruleId).toBe('r_raise');
    expect(dec.explain).toContain('加叫同伴 H 到 4 阶');
    expect(dec.explain).toContain('4♥');
    expect(dec.alert).toEqual({ required: true, text: '加叫到局' });
  });

  it('bid(unbid) picks the cheapest legal unbid suit; bid literal/partner_suit and level work', () => {
    const d = doc([
      {
        id: 'gen', pattern: '... - ?', priority: 1,
        rules: [
          rule('r_unbid', { action: { kind: 'bid', suit: 'unbid' }, requires: { kind: 'hcp', min: 6, max: 9 } }),
          rule('r_lit', { action: { kind: 'bid', suit: 'D', level: 2 }, requires: { kind: 'hcp', min: 10, max: 12 } }),
        ],
      },
    ]);
    // 1H - P：未叫 S/D/C 中按 bidRank 最小的是 1S
    expect(ask(d, 'S', ['1H', 'P'], 'QJ32.32.K432.432').call).toBe('1S');
    // 2 阶 D 字面量
    expect(ask(d, 'S', ['1H', 'P'], 'AQ32.KQ2.432.432').call).toBe('2D');
  });

  it('cue bids opp_suit; cheapest respects strains and minLevel', () => {
    const d = doc([
      {
        id: 'gen', pattern: '... - ?', priority: 1,
        rules: [
          rule('r_cue', { action: { kind: 'cue' }, requires: { kind: 'hcp', min: 10, max: 15 } }),
          rule('r_ch', { action: { kind: 'cheapest', strains: ['D', 'C'], minLevel: 2 }, requires: { kind: 'hcp', min: 16, max: 18 } }),
        ],
      },
    ]);
    // 1S 开叫，E 扣叫对手 S → 2S
    expect(ask(d, 'E', ['1S'], 'QJ2.KJ2.A432.432').call).toBe('2S');
    // 1S 开叫，16-18 点，cheapest(D,C)≥2 阶：2C/2D 都高于 1S，取更低叫品 2C
    expect(ask(d, 'E', ['1S'], 'AQ2.KQ2.AQ32.432').call).toBe('2C');
  });

  it('unresolvable action is a candidate exclusion with stage=action (not an exception) and falls back', () => {
    const d = doc([
      {
        id: 'gen', pattern: '... - 1NT - ?', priority: 1,
        rules: [rule('r_raise', { action: { kind: 'raise', target: 'partner_suit' }, explain: '加叫同伴' })],
      },
    ]);
    // 1NT 开叫，E 争叫：同伴 W 尚未叫牌，没有可加叫花色 → 排除该候选
    const dec = ask(d, 'E', ['1NT'], 'AKQ2.KQ2.A43.432');
    expect(dec.mode).toBe('fallback');
    expect(dec.call).not.toBe('P');
    expect(dec.explain).toMatch(/自然 fallback/);
    const excl = dec.candidates.find((c) => c.ruleId === 'r_raise');
    expect(excl?.status).toBe('excluded');
    expect(excl?.exclusion?.stage).toBe('action');
  });

  it('resolveAction exits cleanly on action failures without throwing', () => {
    const legal: Call[] = ['P', '1S', '1NT', '2C', '2D', '2H', '2S', '2NT', '3C'];
    const facts: any = { partner_suit: 'none', my_suit: 'none', agreed_suit: 'none', unbid_suits: [], opp_suit: 'none' };
    expect(resolveAction({ kind: 'raise', target: 'partner_suit' }, { legal, facts })).toMatchObject({ ok: false });
    expect(resolveAction({ kind: 'cue' }, { legal, facts })).toMatchObject({ ok: false });
    expect(resolveAction({ kind: 'bid', suit: 'unbid' }, { legal, facts })).toMatchObject({ ok: false });
    expect(resolveAction({ kind: 'cheapest', minLevel: 7 }, { legal, facts })).toMatchObject({ ok: false });
    expect(resolveAction({ kind: 'bid', suit: 'D', level: 7 }, { legal, facts })).toMatchObject({ ok: false });
    expect(resolveAction({ kind: 'bid', suit: 'D' }, { legal, facts })).toEqual({ ok: true, call: '2D' });
  });
});
