import { describe, expect, it } from 'vitest';
import { parseHand } from '@hayato/bridge-core';
import { loadSystem, normalizeSystemDoc, type SystemDoc } from '@hayato/bridge-system';
import { chooseBidAsync, createAuctionConsistentSampler, emptyKnowledge } from '@hayato/bridge-engine';
import { createNodeSolver } from '@hayato/bridge-solver';

/**
 * 需求对应：D5/D32（BridgeBidder 对照：叫牌一致采样 + 真实 DDS + IMP 仲裁端到端）。
 * 不走 fake solver：bridge-dds WASM 真算双明手，验证 arbitration 路径真实可用。
 */
const doc = normalizeSystemDoc({
  schemaVersion: 1, id: 'arb-int', name: 'ArbInt', version: 1, config: {}, conventions: {},
  trees: [{ id: 'main', states: [{
    id: 'open', pattern: '?',
    rules: [
      { id: 'r_3nt', priority: 10, call: '3NT', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'S', min: 5 }] }, explain: '3NT' },
      { id: 'r_4s', priority: 10, call: '4S', requires: { kind: 'and', of: [{ kind: 'hcp', min: 15, max: 17 }, { kind: 'suitLength', suit: 'D', min: 5 }] }, explain: '4S' },
    ],
  }] }],
} as unknown as SystemDoc);

describe('arbitration integration: consistent sampling + real DDS + IMP (D5/D32)', () => {
  it('runs chooseBidAsync with real bridge-dds solver and auction-consistent sampler', async () => {
    const system = loadSystem(doc);
    const hand = parseHand('AQ32.KJ2.AQ32.32'); // 16 HCP，两候选均差 1 张套长（软拟合相同）
    const sampler = createAuctionConsistentSampler({
      system, auction: [], dealer: 'N', vulnerability: 'None', timeBudgetMs: 2000, maxAttempts: 500,
    });
    const dds = await createNodeSolver();
    const solver = {
      async ddTable(deal: any, dealer: any, vulnerability: any) {
        const t = await dds.ddTable(deal, dealer, vulnerability);
        return { tricks: t.tricks as unknown as Record<string, Record<string, number>> };
      },
    };
    const d = await chooseBidAsync({
      system, auction: [], dealer: 'N', vulnerability: 'None', seat: 'N', hand, knowledge: emptyKnowledge(),
      config: { arbitration: { samplesPerCandidate: 2, minCandidates: 2 } } as any,
    }, { solver, sampler });
    expect(['arbitrated', 'soft']).toContain(d.mode);
    expect(d.arbitration).toBeTruthy();
    expect(d.arbitration?.samples).toBeGreaterThan(0);
    expect(d.arbitration?.trigger).toMatch(/soft-degraded/);
    expect(['3NT', '4S']).toContain(d.call);
  }, 60000);
});
