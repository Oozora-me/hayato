import { describe, expect, it } from 'vitest';
import { parseHand, type Seat } from '@hayato/bridge-core';
import { evaluate, handView } from '@hayato/bridge-constraints';
import { loadSystem, normalizeSystemDoc, type SystemDoc } from '@hayato/bridge-system';
import {
  chooseBid, chooseBidAsync, createAuctionConsistentSampler, emptyKnowledge, sampleConsistentDeals,
} from '../src';

/**
 * 需求对应：D5/D31-D34（BridgeBidder 对照：负向推理 / 自然 fallback / 叫牌一致采样 / DD+IMP 仲裁）。
 * 对照文档：docs/designs/D-001-practice-ground/13-bb-parity-analysis.md
 */
const hcpLen = (minHcp: number, maxHcp: number, suit: 'S' | 'H' | 'D' | 'C', minLen: number) => ({
  kind: 'and' as const,
  of: [
    { kind: 'hcp' as const, min: minHcp, max: maxHcp },
    { kind: 'suitLength' as const, suit, min: minLen },
  ],
});

const negDoc = normalizeSystemDoc({
  schemaVersion: 1, id: 'neg', name: 'Neg', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states: [{
    id: 'open', pattern: '?',
    rules: [
      { id: 'r_2s', priority: 20, call: '2S', requires: hcpLen(15, 17, 'S', 5), shows: hcpLen(15, 17, 'S', 5), explain: '15-17, 5+S' },
      { id: 'r_1s', priority: 10, call: '1S', requires: hcpLen(12, 14, 'S', 4), shows: hcpLen(12, 14, 'S', 4), explain: '12-14, 4+S' },
    ],
  }] }],
}) as SystemDoc;

const samplerDoc = normalizeSystemDoc({
  schemaVersion: 1, id: 'samp', name: 'Sample', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states: [
    { id: 'open', pattern: '?', rules: [
      { id: 'r_open', priority: 10, call: '1S', requires: hcpLen(12, 21, 'S', 5), shows: hcpLen(12, 21, 'S', 5), explain: '1S 12-21 5+S' },
    ] },
    { id: 'resp', pattern: '1S - P - ?', rules: [
      { id: 'r_raise', priority: 20, call: '2S', requires: hcpLen(6, 9, 'S', 3), shows: hcpLen(6, 9, 'S', 3), explain: '2S simple raise' },
      { id: 'r_1nt', priority: 10, call: '1NT', requires: { kind: 'hcp', min: 6, max: 12 }, explain: '1NT' },
    ] },
  ] }],
}) as SystemDoc;

const softDoc = normalizeSystemDoc({
  schemaVersion: 1, id: 'softcmp', name: 'SoftCmp', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states: [{
    id: 'open', pattern: '?',
    rules: [
      { id: 'r_3nt', priority: 10, call: '3NT', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'S', min: 5 }] }, explain: '3NT' },
      { id: 'r_4s', priority: 10, call: '4S', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'D', min: 5 }] }, explain: '4S' },
    ],
  }] }],
}) as SystemDoc;

describe('BridgeBidder parity primitives (D5/D32)', () => {
  it('negative inference: skipped higher-priority rule requires are negated into derived denies', () => {
    const system = loadSystem(negDoc);
    const hand = parseHand('QJ32.KJ2.AJ32.32'); // 12 HCP, 4 spades
    const d = chooseBid({ system, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand, knowledge: emptyKnowledge() });
    expect(d.call).toBe('1S');
    expect(d.ruleId).toBe('r_1s');
    const derived = d.inference.derivedDenies.find((x) => x.fromRule === 'r_2s');
    expect(derived, '跳过高优先级 r_2s 应产生派生否定').toBeTruthy();
    expect(derived!.strength).toBe('strong');
    // 否定约束是 r_2s requires 的取反：对当前手牌成立（因为当前手牌不满足 15-17 5+S）
    expect(evaluate(derived!.constraint, handView(hand, 'N')).ok).toBe(true);
  });

  it('soft negative inference keeps strength=soft', () => {
    const doc = normalizeSystemDoc({
      ...(negDoc as any),
      trees: [{ id: 'main', states: [{
        id: 'open', pattern: '?',
        rules: [
          { id: 'r_2s', priority: 20, call: '2S', requires: hcpLen(15, 17, 'S', 5), shows: hcpLen(15, 17, 'S', 5), derivedDenies: 'soft', explain: '15-17, 5+S' },
          { id: 'r_1s', priority: 10, call: '1S', requires: hcpLen(12, 14, 'S', 4), shows: hcpLen(12, 14, 'S', 4), explain: '12-14, 4+S' },
        ],
      }] }],
    } as any);
    const system = loadSystem(doc);
    const d = chooseBid({ system, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand: parseHand('QJ32.KJ2.AJ32.32'), knowledge: emptyKnowledge() });
    expect(d.inference.derivedDenies.find((x) => x.fromRule === 'r_2s')?.strength).toBe('soft');
  });

  it('natural fallback chooses meaningful calls instead of Pass when no rule matches', () => {
    const onlyImpossible = normalizeSystemDoc({
      schemaVersion: 1, id: 'none', name: 'None', version: 1, config: {}, conventions: {},
      trees: [{ id: 'main', states: [{ id: 'open', pattern: '?', rules: [
        { id: 'r_impossible', priority: 10, call: '7NT', requires: { kind: 'hcp', min: 35, max: 37 }, explain: '35-37' },
      ] }] }],
    }) as SystemDoc;
    const system = loadSystem(onlyImpossible);
    const hand = parseHand('AQ32.KJ2.A432.32');
    const d = chooseBid({ system, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand, knowledge: emptyKnowledge() });
    expect(d.mode).toBe('fallback');
    expect(d.call).not.toBe('P');
    expect(d.explain).toMatch(/自然 fallback/);
    expect(d.candidates.find((c) => c.isFallback)?.exclusion?.stage).toBe('undiscussed');
  });

  it('auction-consistent sampling reproduces partner calls by engine replay', () => {
    const system = loadSystem(samplerDoc);
    const res = sampleConsistentDeals({
      system,
      auction: ['1S', 'P', '2S', 'P'],
      dealer: 'N', vulnerability: 'None', seat: 'N',
      hand: parseHand('KQJ32.AJ2.Q32.32'),
      count: 8, seed: 'consistent-test', timeBudgetMs: 5000, maxAttempts: 5000,
    });
    expect(res.accepted).toBe(8);
    expect(res.deals.length).toBe(8);
    for (const deal of res.deals) {
      // 固定 N 手牌不变
      expect(deal.N).toEqual(parseHand('KQJ32.AJ2.Q32.32'));
      // 搭档 S 必须由引擎复现 2S（规则或自然加叫），因此至少有 3 张 ♠ 支持
      const v = handView(deal.S, 'S');
      expect(v.length('S')).toBeGreaterThanOrEqual(3);
      expect(v.hcp()).toBeGreaterThanOrEqual(4);
    }
    // 明显不可能被复现的搭档叫品（S 7NT）→ 全部拒绝，证明 replay 一致性检查真实生效
    const bad = sampleConsistentDeals({
      system,
      auction: ['1S', 'P', '7NT', 'P'],
      dealer: 'N', vulnerability: 'None', seat: 'N',
      hand: parseHand('KQJ32.AJ2.Q32.32'),
      count: 3, seed: 'consistent-bad', timeBudgetMs: 300, maxAttempts: 30,
    });
    expect(bad.accepted).toBe(0);
  });

  it('DD+IMP arbitration works with real auction-consistent sampler (fake DD solver)', async () => {
    const system = loadSystem(softDoc);
    const hand = parseHand('AQ32.KJ2.AQ32.32');
    const sampler = createAuctionConsistentSampler({ system, auction: [], dealer: 'N', vulnerability: 'None', timeBudgetMs: 2000, maxAttempts: 2000 });
    const solver = {
      async ddTable() {
        const t = { N: 8, E: 5, S: 8, W: 5 };
        const tricks = { S: { N: 10, E: 3, S: 10, W: 3 }, H: { N: 7, E: 6, S: 7, W: 6 }, D: { N: 8, E: 5, S: 8, W: 5 }, C: { N: 7, E: 6, S: 7, W: 6 }, NT: { N: 8, E: 5, S: 8, W: 5 } };
        void t;
        return { tricks };
      },
    };
    const d = await chooseBidAsync({
      system, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand, knowledge: emptyKnowledge(),
      config: { arbitration: { samplesPerCandidate: 12 } },
    } as any, { solver, sampler });
    expect(d.mode).toBe('arbitrated');
    expect(d.call).toBe('4S');
    expect(d.arbitration?.samples).toBeGreaterThan(0);
    expect(d.arbitration?.overturned).toBe(true);
  });
});
