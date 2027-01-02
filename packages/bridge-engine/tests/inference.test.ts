import { describe, expect, it } from 'vitest';
import {
  cardRank, cardSuit, fullDeck, parseHand,
  type Call, type Deal, type Hand, type Seat,
} from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem, normalizeSystemDoc } from '@hayato/bridge-system';
import { chooseBid, createSession, emptyKnowledge } from '../src';

/** 需求：D4 shows/denies 约束上下文；D18 推理链；D35 裁决分层（GF 不被 Pass 掉）。 */

/** 用指定座位的手牌构造一副完整合法牌（其余牌按固定顺序补全；测试不关心分布） */
function makeDeal(partial: Partial<Record<Seat, string>>): Deal {
  const hands: Record<Seat, Hand> = { N: parseHand('...'), E: parseHand('...'), S: parseHand('...'), W: parseHand('...') };
  const used = new Set<string>();
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    if (!partial[seat]) continue;
    const parsed = parseHand(partial[seat]!);
    for (const suit of ['S', 'H', 'D', 'C'] as const) {
      for (const rank of parsed[suit]) {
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
    for (const suit of ['S', 'H', 'D', 'C'] as const) {
      hands[seat][suit].sort((a, b) => 'AKQJT98765432'.indexOf(a) - 'AKQJT98765432'.indexOf(b));
    }
  }
  return hands as Deal;
}

describe('推理与约束上下文（需求 D4 / D18）', () => {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);

  it('show 进入 shows、派生的 denies 进入 denies，且按座位分桶', () => {
    const deal = makeDeal({ N: 'AKQ42.K3.QJ43.85' });
    let session = createSession({ system, deal, dealer: 'N', vulnerability: 'None', userSeat: null, mode: 'selfplay', seed: 'inference-seed-1' });
    const d = session.suggested()!;
    expect(d.seat).toBe('N');
    expect(d.ruleId).toBe('r_open_1s');
    expect(d.call).toBe('1S');
    expect(d.inference.added.some((e) => e.source === 'rule' && e.ruleId === 'r_open_1s' && !e.strength)).toBe(true);
    expect(d.inference.derivedDenies.map((x) => x.fromRule)).toEqual(expect.arrayContaining(['r_open_2c_strong', 'r_open_2nt']));

    session = session.autoCall();
    const k = session.state.knowledge.bySeat.N;
    expect(k.shows.some((e) => e.source === 'rule' && e.ruleId === 'r_open_1s')).toBe(true);
    expect(k.shows.some((e) => e.source === 'derived')).toBe(false);
    expect(k.denies.some((e) => e.source === 'derived' && e.ruleId === 'r_open_2c_strong')).toBe(true);
    expect(k.denies.some((e) => e.source === 'rule' && e.ruleId === 'r_open_1s')).toBe(false);
    expect(k.establishes.forcing).not.toBe('game');
  });

  it('显式 denies 写入 denies 桶，不会混入 shows', () => {
    const doc = normalizeSystemDoc({
      schemaVersion: 1, id: 'deny-test', name: 'Deny Test', version: 1, config: {}, conventions: {},
      trees: [{
        id: 't',
        states: [{
          id: 'st', pattern: '?', coverage: 'partial',
          rules: [
            {
              id: 'r_2s_preempt', priority: 10, call: '2S',
              requires: { kind: 'and', of: [{ kind: 'hcp', min: 6, max: 10 }, { kind: 'suitLength', suit: 'S', min: 6, max: 13 }] },
              shows: { kind: 'hcp', min: 6, max: 10 },
              denies: [{ constraint: { kind: 'suitLength', suit: 'S', min: 0, max: 5 }, strength: 'strong', text: '不足 6 张黑桃' }],
              explain: '弱二 2S',
            },
            { id: 'r_pass', priority: 1, call: 'P', requires: { kind: 'hcp', min: 0, max: 37 }, explain: 'Pass' },
          ],
        }],
      }],
    });
    const sys = loadSystem(doc);
    const hand = parseHand('KQJ982.73.J85.94');
    const d = chooseBid({
      system: sys, auction: [], dealer: 'S', vulnerability: 'None', seat: 'S', hand,
      knowledge: emptyKnowledge(),
    });
    expect(d.call).toBe('2S');
    const addedShow = d.inference.added.filter((e) => e.ruleId === 'r_2s_preempt' && !e.strength);
    const addedDeny = d.inference.added.filter((e) => e.ruleId === 'r_2s_preempt' && e.strength === 'strong');
    expect(addedShow.length).toBe(1);
    expect(addedDeny.length).toBe(1);
    expect(d.establishes.forcing).toBe('none');
    const deal = makeDeal({ S: 'KQJ982.73.J85.94' });
    const session = createSession({ system: sys, deal, dealer: 'S', vulnerability: 'None', userSeat: null, mode: 'selfplay', seed: 'deny-seed' }).autoCall();
    const k = session.state.knowledge.bySeat.S;
    expect(k.shows.some((e) => e.source === 'rule' && e.ruleId === 'r_2s_preempt')).toBe(true);
    expect(k.denies.some((e) => e.source === 'rule' && e.ruleId === 'r_2s_preempt' && e.strength === 'strong')).toBe(true);
    expect(k.shows.some((e) => e.strength === 'strong')).toBe(false);
  });

  it('用户叫出体系叫品后，同伴只按叫品的正常含义理解，不看叫牌人实际手牌（D4/D19）', () => {
    // S 实际只有 10 点、4 张梅花，仍叫 2C；N 看不见 S 的牌，必须按 2/1 逼局（13+）继续
    const deal = makeDeal({
      N: 'AQ3.K32.KQJ984.2',
      S: '42.J65.A73.KQ875',
    });
    let session = createSession({
      system, deal, dealer: 'N', vulnerability: 'None', userSeat: 'S', mode: 'no-opponent', seed: 'partner-reads-bid',
    });
    session = session.autoCall(); // N 1D
    expect(session.state.calls[0]).toBe('1D');
    session = session.autoCall(); // E Pass（无对手）
    session = session.apply('2C');
    const user = session.state.decisions.find((d) => d.seat === 'S' && d.call === '2C');
    expect(user?.ruleId).toBe('r_1d_2c');
    expect(user?.establishes.gameForce).toBe(true);
    const shown = session.state.knowledge.bySeat.S.shows.find((e) => e.ruleId === 'r_1d_2c');
    expect(JSON.stringify(shown?.constraint)).toMatch(/"min":13/);
    expect(session.state.knowledge.bySeat.S.establishes.gameForce).toBe(true);

    session = session.autoCall(); // W Pass
    session = session.autoCall(); // N 再叫：按 2/1 逼局处理，不得 Pass
    const north = session.state.decisions.filter((d) => d.seat === 'N').at(-1);
    expect(north?.call).not.toBe('P');
    expect(north?.mode).not.toBe('undiscussed');
  });

  it('用户开叫 1S 即使黑桃不足，同伴仍按正常 1S 开叫应叫（D4）', () => {
    const deal = makeDeal({
      N: 'AKT.KQ9.QJ4.8532', // 3 张黑桃，仍开叫 1S
      S: 'QJ43.A32.K76.QT9',
    });
    let session = createSession({
      system, deal, dealer: 'N', vulnerability: 'None', userSeat: 'N', mode: 'no-opponent', seed: 'partner-reads-1s',
    });
    session = session.apply('1S');
    const open = session.state.decisions[0];
    expect(open?.ruleId).toBe('r_open_1s');
    expect(open?.modeDetail?.gap).toBe('outside-rule');
    const shown = session.state.knowledge.bySeat.N.shows.find((e) => e.ruleId === 'r_open_1s');
    expect(JSON.stringify(shown?.constraint)).toMatch(/"suit":"S"/);
    expect(JSON.stringify(shown?.constraint)).toMatch(/"min":5/);

    session = session.autoCall(); // E
    session = session.autoCall(); // S 应叫：按 1S 正常应叫，不因开叫人实际只有 3 张黑桃而改读
    const south = session.state.decisions.find((d) => d.seat === 'S');
    expect(south?.call).toBe('3S'); // 4 张支持、11 点 → 限制性/进局加叫一类正常 1S 应叫
    expect(south?.ruleId).toMatch(/1s/);
  });

  it('GF 未被 Pass 掉：Jacoby 2NT 建立 gameForce 后，开叫人至少叫到局', () => {
    const optional = loadSystem(BUILTIN_SYSTEMS[0]!, { overrides: { conventions: { jacoby_2nt: true } } });
    const responder = parseHand('QJ432.AQ2.A42.32'); // 5 张黑桃、13 点、4 张以上支持 → Jacoby 2NT
    const d1 = chooseBid({
      system: optional, auction: ['1S', 'P'], dealer: 'N', vulnerability: 'None', seat: 'S', hand: responder,
      knowledge: emptyKnowledge(),
    });
    expect(d1.call).toBe('2NT');
    expect(d1.establishes.gameForce).toBe(true);
    const opener = parseHand('AKQ42.K3.QJ4.853'); // 低限 1S 开叫
    const d2 = chooseBid({
      system: optional, auction: ['1S', 'P', '2NT', 'P'] as Call[], dealer: 'N', vulnerability: 'None', seat: 'N', hand: opener,
      knowledge: emptyKnowledge(),
    });
    expect(d2.call).not.toBe('P');
  });
});
