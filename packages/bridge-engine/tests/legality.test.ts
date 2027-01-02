import { describe, expect, it } from 'vitest';
import {
  cardRank, cardSuit, createRng, fullDeck, parseHand, shuffle,
  legalCalls, type Call, type Deal, type Hand, type Seat,
} from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem, normalizeSystemDoc, type SystemDoc } from '@hayato/bridge-system';
import { chooseBid, createSession, emptyKnowledge, type BidRequest } from '../src';

/** 需求：D7（唯一叫品/冲突报错）、D35（裁决分层）；Step 0 合法性防线 + 300 副 fuzz 不变量。 */

const SEATS: Seat[] = ['N', 'E', 'S', 'W'];
const SUITS = ['S', 'H', 'D', 'C'] as const;

function randomDeal(seed: string): Deal {
  const rng = createRng(seed);
  const cards = shuffle(rng, fullDeck());
  const deal = {} as Deal;
  let idx = 0;
  for (const seat of SEATS) {
    const hand: Hand = { S: [], H: [], D: [], C: [] };
    for (let i = 0; i < 13; i += 1) {
      const card = cards[idx++]!;
      hand[cardSuit(card)].push(cardRank(card));
    }
    for (const s of SUITS) hand[s].sort((a, b) => 'AKQJT98765432'.indexOf(a) - 'AKQJT98765432'.indexOf(b));
    deal[seat] = hand;
  }
  return deal;
}

const badDoc = normalizeSystemDoc({
  schemaVersion: 1,
  id: 'illegal-rule-test',
  name: 'Illegal Rule Test',
  version: 1,
  config: {},
  conventions: {},
  trees: [{
    id: 't',
    states: [{
      id: 'st',
      pattern: '1S - * - ?',
      coverage: 'partial',
      rules: [
        { id: 'r_illegal_repeat_1s', priority: 20, call: '1S', requires: { kind: 'hcp', min: 0, max: 37 }, explain: '非法重复叫 1S' },
        { id: 'r_legal_pass', priority: 10, call: 'P', requires: { kind: 'hcp', min: 0, max: 37 }, explain: 'Pass' },
      ],
    }],
  }],
});

describe('引擎合法性防线（需求 D7/D35，Step 0-2）', () => {
  it('chooseBid 过滤非法叫品：同为硬命中也不返回 1S，候选标记 legality 排除', () => {
    const system = loadSystem(badDoc);
    const req: BidRequest = {
      system,
      auction: ['1S', 'P'],
      dealer: 'N',
      vulnerability: 'None',
      seat: 'S',
      hand: parseHand('KQ2.KJ3.QJ42.32'),
      knowledge: emptyKnowledge(),
    };
    const d = chooseBid(req);
    expect(d.call).toBe('P');
    expect(d.ruleId).toBe('r_legal_pass');
    const badCand = d.candidates.find((c) => c.ruleId === 'r_illegal_repeat_1s');
    expect(badCand).toBeDefined();
    expect(badCand?.exclusion?.stage).toBe('legality');
    expect(d.candidates.find((c) => c.status === 'selected')?.call).toBe('P');
  });

  it('300 副自对弈（UI 同路径）：非法叫品 0、冲突/异常 0，且每步决策 ∈ legalCalls', () => {
    const system = loadSystem(BUILTIN_SYSTEMS[0]!);
    let decisions = 0;
    let errors: string[] = [];
    const illegal: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      const dealer = SEATS[i % 4]!;
      const vulnerability = (['None', 'NS', 'EW', 'All'] as const)[i % 4]!;
      const seed = `step0-fuzz-${i}`;
      try {
        const deal = randomDeal(seed);
        let session = createSession({ system, deal, dealer, vulnerability, userSeat: null, mode: 'selfplay', seed });
        let guard = 0;
        while (!session.state.ended && guard < 40) {
          const call = session.state.calls;
          const seat = (['N', 'E', 'S', 'W'] as Seat[])[(SEATS.indexOf(dealer) + call.length) % 4]!;
          const legal = legalCalls([...call], seat);
          const d = session.suggested();
          if (!d) break;
          decisions += 1;
          if (!legal.includes(d.call)) {
            illegal.push(`deal ${i}: auction=[${call.join(' ')}] seat=${seat} call=${d.call} rule=${d.ruleId ?? '-'} mode=${d.mode}`);
            break;
          }
          session = session.autoCall();
          guard += 1;
        }
      } catch (error) {
        errors.push(`deal ${i}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect(decisions).toBeGreaterThan(1500);
    expect(illegal, illegal.slice(0, 5).join('\n')).toEqual([]);
    expect(errors, errors.slice(0, 5).join('\n')).toEqual([]);
  });
});
