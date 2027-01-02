import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDealPbn } from '@hayato/bridge-core';
import { loadSystem, normalizeSystemDoc } from '@hayato/bridge-system';
import { createNodeSolver, type DdTable, type DdsSolver } from '@hayato/bridge-solver';
import { evaluateFlow, evaluateFlowBoard, generateFlowBoards, parseParContract, summarizeFlow } from '../src/flow';

/**
 * 需求对应：D22/D32/D34（全流程 + 双明手对照评测）；设计 12-flow-eval。
 */
const DEAL = 'N:KQ4.AJ3.KQ42.Q95 -.-.JT98765.AJ8764 AJ98.K72.A3.KT32 T76532.QT98654.-.-';

// 最小体系：只允许首叫 1NT，其余一律无状态回退 Pass → 自对弈固定得到 1NT-NS
const tiny = loadSystem(normalizeSystemDoc({
  schemaVersion: 1, id: 'tiny-flow', name: 'TinyFlow', version: 1, config: {}, conventions: {},
  trees: [{ id: 'm', states: [
    { id: 'open', pattern: '?', rules: [
      { id: 'r_open', priority: 10, call: '1NT', requires: { kind: 'hcp', min: 10, max: 37 }, explain: '1NT' },
    ] },
    { id: 'after', pattern: '... - ?', rules: [{ id: 'r_pass', priority: 1, call: 'P', requires: { kind: 'true' }, explain: 'Pass' }] },
  ] }],
}));

function fakeSolver(tricksNT = 7, parScore = 90, parContracts = ['1N-NS']): DdsSolver {
  const table: DdTable = {
    tricks: {
      S: { N: 7, E: 6, S: 7, W: 6 }, H: { N: 7, E: 6, S: 7, W: 6 },
      D: { N: 7, E: 6, S: 7, W: 6 }, C: { N: 7, E: 6, S: 7, W: 6 },
      NT: { N: tricksNT, E: 6, S: tricksNT, W: 6 },
    },
    par: { nsScore: parScore, contracts: parContracts },
  };
  return { ddTable: async () => table, ddTableSync: () => table };
}

describe('full-flow dual-dummy evaluation (D22/D32)', () => {
  it('parses DDS par contract strings', () => {
    expect(parseParContract('4S-EW')).toEqual({ level: 4, denom: 'S', doubled: false, side: 'EW' });
    expect(parseParContract('1S-E+1')).toEqual({ level: 1, denom: 'S', doubled: false, side: 'EW' });
    expect(parseParContract('2C-NS+1')).toEqual({ level: 2, denom: 'C', doubled: false, side: 'NS' });
    expect(parseParContract('4S*-NS-2')).toEqual({ level: 4, denom: 'S', doubled: true, side: 'NS' });
    expect(parseParContract('3N-NS')).toEqual({ level: 3, denom: 'NT', doubled: false, side: 'NS' });
    expect(parseParContract('PASS')).toBeNull();
  });

  it('evaluates a board: self-play to final contract, DD tricks, duplicate score and IMP vs par', async () => {
    const board = { id: 'b1', dealer: 'N' as const, vulnerability: 'None' as const, deal: DEAL };
    const r = await evaluateFlowBoard(tiny, board, fakeSolver(7, 90, ['1N-NS']));
    expect(r.error).toBeUndefined();
    expect(r.calls).toEqual(['1NT', 'P', 'P', 'P']);
    expect(r.contractLabel).toBe('1N-NS');
    expect(r.ddTricks).toBe(7);
    expect(r.actualNsScore).toBe(90);
    expect(r.parNsScore).toBe(90);
    expect(r.diffNs).toBe(0);
    expect(r.impVsPar).toBe(0);
    expect(r.parMatch).toBe(true);

    // 实得 6 墩（down 1, -50）vs PAR 90 → 差 140 → 4 IMP
    const down = await evaluateFlowBoard(tiny, board, fakeSolver(6, 90, ['1N-NS']));
    expect(down.actualNsScore).toBe(-50);
    expect(down.diffNs).toBe(-140);
    expect(down.impVsPar).toBe(-4);
  });

  it('aggregates summary metrics (par match, mean abs IMP, blowups, pass-outs, distribution)', () => {
    const base = {
      dealer: 'N' as const, vulnerability: 'None' as const, calls: [], decisions: 4,
      ddTricks: 7, actualNsScore: 90, parNsScore: 90, parContracts: ['1N-NS'], diffNs: 0, impVsPar: 0, parMatch: true,
    };
    const results = [
      { ...base, id: 'a', passedOut: false, contract: { level: 1, denom: 'NT', doubled: 0, declarer: 'N' as const }, contractLabel: '1N-NS' },
      { ...base, id: 'b', passedOut: false, contract: { level: 2, denom: 'NT', doubled: 0, declarer: 'N' as const }, contractLabel: '2N-NS', diffNs: -400, impVsPar: -9, parMatch: false },
      { ...base, id: 'c', passedOut: true, contract: null, contractLabel: 'PASS', calls: ['P', 'P', 'P', 'P'], decisions: 4, parMatch: true, diffNs: 0, impVsPar: 0, actualNsScore: 0, ddTricks: null },
    ];
    const s = summarizeFlow(results as any);
    expect(s.boards).toBe(3);
    expect(s.evaluated).toBe(3);
    expect(s.passOuts).toBe(1);
    expect(s.parMatched).toBe(2);
    expect(s.parMatchPct).toBeCloseTo(66.7, 1);
    expect(s.meanAbsImp).toBe(3);
    expect(s.totalAbsImp).toBe(9);
    expect(s.blowupBoards).toBe(1);
    expect(s.contractDist).toMatchObject({ '1NT': 1, '2NT': 1, PASS: 1 });
  });

  it('generates deterministic complete boards (4×13 cards) and fixed golden board set is valid', () => {
    const a = generateFlowBoards(4, 'det');
    const b = generateFlowBoards(4, 'det');
    expect(a).toEqual(b);
    expect(a.map((x) => x.dealer)).toEqual(['N', 'E', 'S', 'W']);
    for (const board of a) {
      const parsed = parseDealPbn(board.deal);
      expect(parsed.errors, board.id).toEqual([]);
    }
    const here = path.dirname(fileURLToPath(import.meta.url));
    const file = path.resolve(here, '../golden/two-over-one-gf/flow-boards.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(data.boards.length).toBe(200);
    expect(data.boards[0].id).toBe('flow-golden-000');
    expect(new Set(data.boards.map((b: any) => b.dealer)).size).toBe(4);
    expect(new Set(data.boards.map((b: any) => b.vulnerability)).size).toBe(4);
    for (const board of data.boards) {
      expect(parseDealPbn(board.deal).errors, board.id).toEqual([]);
    }
  });

  it('evaluates both no-opponent (EW auto-pass) and with-opponent (EW engine) scenarios', async () => {
    // 无对手：EW 自动 Pass（decision.explain 可见）；有敌手：EW 由引擎正常叫牌
    const board = { id: 'b1', dealer: 'N' as const, vulnerability: 'None' as const, deal: DEAL };
    const report = await evaluateFlow(tiny, [board], fakeSolver(7, 90, ['1N-NS']), { modes: ['no-opponent', 'with-opponent'] });
    expect(report.scenarios.map((s) => s.mode)).toEqual(['no-opponent', 'with-opponent']);
    expect(report.summary.boards).toBe(2);
    expect(report.summary.evaluated).toBe(2);
    expect(report.summary.errors).toBe(0);
    expect(report.summary.fallbackRate).toBeGreaterThanOrEqual(0);
    expect(report.results[0]!.mode).toBe('no-opponent');
    expect(report.results[1]!.mode).toBe('with-opponent');
    expect(report.results[0]!.calls[1]).toBe('P');
    expect(report.summary.distinctStates).toBeGreaterThanOrEqual(0);
  });

  it('runs on the real bridge-dds solver (Node WASM): DD table + par available', async () => {
    const solver = await createNodeSolver();
    const deal = parseDealPbn(DEAL).deal;
    const table = await solver.ddTable(deal, 'N', 'None');
    for (const denom of ['S', 'H', 'D', 'C', 'NT'] as const) {
      for (const seat of ['N', 'E', 'S', 'W'] as const) {
        const v = table.tricks[denom][seat];
        expect(v, `${denom}/${seat}`).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(13);
      }
    }
    expect(table.par?.nsScore).toBeTypeOf('number');
    expect(Array.isArray(table.par?.contracts)).toBe(true);
    // 真实求解一整副（含自对弈）
    const report = await evaluateFlow(tiny, [{ id: 'real-1', dealer: 'N', vulnerability: 'None', deal: DEAL }], solver, { modes: ['no-opponent'] });
    expect(report.summary.errors).toBe(0);
    expect(report.summary.evaluated).toBe(1);
    expect(report.results[0]!.contractLabel).toBe('1N-NS');
    expect(report.results[0]!.ddTricks).toBeTypeOf('number');
  });
});
