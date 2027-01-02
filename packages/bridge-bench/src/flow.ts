import {
  dealToPbn, deriveContract, impsForDiff, parseDealPbn, scoreContract, sideOf,
  type Call, type Contract, type Deal, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import type { LoadedSystem } from '@hayato/bridge-system';
import { dealConstrained } from '@hayato/bridge-deal';
import { createSession } from '@hayato/bridge-engine';
import type { DdTable, DdsSolver } from '@hayato/bridge-solver';

/**
 * 全流程 + 双明手对照（12-flow-eval）：
 * 固定牌集 → 体系自对弈到叫牌结束 → 最终定约 → DDS 4×5 表 + PAR → 实际定约的 DD 结果/复式得分
 * → 与 PAR 的差额（IMP）与命中率 → 汇总报告。
 * 支持两种场景：
 *  - no-opponent：NS 引擎自叫（搭档引擎代叫），EW 自动 Pass（与练习场“无对手”一致）
 *  - with-opponent：NS/EW 都按体系自叫（有敌手，EW 可用独立 oppSystem）
 */
export type FlowMode = 'no-opponent' | 'with-opponent';

export interface FlowBoard {
  id: string;
  dealer: Seat;
  vulnerability: Vulnerability;
  deal: string;
}

export interface FlowBoardResult {
  id: string;
  mode: FlowMode;
  dealer: Seat;
  vulnerability: Vulnerability;
  calls: Call[];
  decisions: number;
  fallbackSteps: number;
  modeCounts: Record<string, number>;
  stateIds: string[];
  passedOut: boolean;
  contract: { level: number; denom: string; doubled: number; declarer: Seat } | null;
  contractLabel: string | null;
  ddTricks: number | null;
  actualNsScore: number | null;
  parNsScore: number | null;
  parContracts: string[];
  diffNs: number | null;
  impVsPar: number | null;
  parMatch: boolean;
  error?: string;
}

export interface FlowSummary {
  boards: number;
  evaluated: number;
  passOuts: number;
  parMatched: number;
  parMatchPct: number;
  meanAbsImp: number;
  totalAbsImp: number;
  blowupBoards: number;
  meanAbsDiffNs: number;
  doubledContracts: number;
  avgLevel: number;
  contractDist: Record<string, number>;
  modeCounts: Record<string, number>;
  fallbackSteps: number;
  fallbackRate: number;
  distinctStates: number;
  avgDecisions: number;
  errors: number;
}

export interface FlowScenario {
  mode: FlowMode;
  summary: FlowSummary;
  results: FlowBoardResult[];
}

export interface FlowReport {
  systemId: string;
  systemVersion: number;
  generatedAt: string;
  summary: FlowSummary;
  scenarios: FlowScenario[];
  results: FlowBoardResult[];
}

const SEATS: Seat[] = ['N', 'E', 'S', 'W'];
const VULS: Vulnerability[] = ['None', 'NS', 'EW', 'All'];

/** 固定种子生成一组可复现的完整牌（4 家 × 13 张） */
export function generateFlowBoards(count: number, prefix = 'flow'): FlowBoard[] {
  const out: FlowBoard[] = [];
  const width = Math.max(2, String(count - 1).length);
  for (let i = 0; i < count; i += 1) {
    const dealer = SEATS[i % 4]!;
    // 轮转四个位置时也轮转四种局况：16 副一循环，覆盖 4 庄位 × 4 局况
    const vulnerability = VULS[Math.floor(i / 4) % 4]!;
    const { deal } = dealConstrained({ dealer, vulnerability, seed: `${prefix}-${i}` });
    out.push({ id: `${prefix}-${String(i).padStart(width, '0')}`, dealer, vulnerability, deal: dealToPbn(deal, 'N') });
  }
  return out;
}

export function contractTag(contract: Contract, dealer: Seat): string {
  void dealer;
  const dbl = contract.doubled === 2 ? 'XX' : contract.doubled === 1 ? 'X' : '';
  return `${contract.level}${contract.denom === 'NT' ? 'N' : contract.denom}${dbl}-${sideOf(contract.declarer)}`;
}

/** 解析 DDS DealerPar 的定约字符串，如 4S-EW、1S-E+1、2C-NS+1、4S*-NS-2、PASS */
export function parseParContract(raw: string): { level: number; denom: string; doubled: boolean; side: 'NS' | 'EW' } | null {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (s === 'PASS') return null;
  const m = /^([1-7])(N|NT|C|D|H|S)(\*|X|XX)?-([NESW]+)([+-]\d+)?$/.exec(s);
  if (!m) return null;
  const denom = m[2] === 'N' || m[2] === 'NT' ? 'NT' : m[2]!;
  const side = m[4]!.includes('N') || m[4]!.includes('S') ? 'NS' : 'EW';
  return { level: Number(m[1]), denom, doubled: Boolean(m[3]), side };
}

function parIncludes(parContracts: readonly string[], tag: string): boolean {
  const m = /^([1-7])(N|NT|C|D|H|S)(XX|X)?-(NS|EW)$/.exec(tag.toUpperCase());
  if (!m) return false;
  const target = { level: Number(m[1]), denom: m[2] === 'N' ? 'NT' : m[2]!, side: m[4] as 'NS' | 'EW' };
  return parContracts.some((c) => {
    const p = parseParContract(c);
    if (!p) return false;
    return p.level === target.level && p.denom === target.denom && p.side === target.side;
  });
}

export interface EvaluateFlowBoardOptions {
  mode?: FlowMode;
  /** 有敌手模式下 EW 的体系（缺省与 NS 同体系） */
  oppSystem?: LoadedSystem;
}

/** 单副：自对弈到结束 → DDS 双明手表/PAR → 与 PAR 差额 */
export async function evaluateFlowBoard(
  system: LoadedSystem,
  board: FlowBoard,
  solver: DdsSolver,
  opts: EvaluateFlowBoardOptions = {},
): Promise<FlowBoardResult> {
  const mode = opts.mode ?? 'no-opponent';
  const base: FlowBoardResult = {
    id: board.id, mode, dealer: board.dealer, vulnerability: board.vulnerability,
    calls: [], decisions: 0, fallbackSteps: 0, modeCounts: {}, stateIds: [],
    passedOut: false, contract: null, contractLabel: null,
    ddTricks: null, actualNsScore: null, parNsScore: null, parContracts: [], diffNs: null, impVsPar: null, parMatch: false,
  };
  try {
    const parsed = parseDealPbn(board.deal);
    if (parsed.errors.length > 0) throw new Error(`非法牌局：${parsed.errors[0]}`);
    const deal: Deal = parsed.deal;
    let session = createSession({
      system,
      ...(mode === 'with-opponent' ? { oppSystem: opts.oppSystem ?? system } : {}),
      deal, dealer: board.dealer, vulnerability: board.vulnerability,
      userSeat: null, mode: mode === 'with-opponent' ? 'selfplay' : 'no-opponent', seed: `flow-eval-${board.id}-${mode}`,
    });
    let guard = 0;
    while (!session.state.ended && guard < 80) {
      session = session.autoCall();
      guard += 1;
    }
    if (!session.state.ended) throw new Error('叫牌未在 80 步内结束（存在死循环/异常）');
    const calls = [...session.state.calls];
    const contract = deriveContract(calls, board.dealer);
    const dd: DdTable = await solver.ddTable(deal, board.dealer, board.vulnerability);
    const modeCounts: Record<string, number> = {};
    const stateSet = new Set<string>();
    let fallbackSteps = 0;
    for (const d of session.state.decisions) {
      modeCounts[d.mode] = (modeCounts[d.mode] ?? 0) + 1;
      if (d.mode === 'fallback') fallbackSteps += 1;
      if (d.ruleId) {
        const found = system.rulesById.get(d.ruleId);
        if (found) stateSet.add(found.state.id);
      }
    }
    const result: FlowBoardResult = {
      ...base,
      calls,
      decisions: session.state.decisions.length,
      fallbackSteps,
      modeCounts,
      stateIds: [...stateSet].sort(),
      passedOut: contract === null,
      contract: contract ? { level: contract.level, denom: contract.denom, doubled: contract.doubled, declarer: contract.declarer } : null,
      contractLabel: contract ? contractTag(contract, board.dealer) : 'PASS',
      parNsScore: dd.par?.nsScore ?? null,
      parContracts: dd.par ? [...dd.par.contracts] : [],
    };
    if (contract) {
      const tricks = dd.tricks[contract.denom]?.[contract.declarer];
      if (typeof tricks === 'number') {
        result.ddTricks = tricks;
        const sc = scoreContract({ contract, tricks, vulnerability: board.vulnerability });
        result.actualNsScore = sc.nsScore;
      }
    } else {
      result.actualNsScore = 0;
    }
    if (result.actualNsScore !== null && result.parNsScore !== null) {
      result.diffNs = result.actualNsScore - result.parNsScore;
      result.impVsPar = impsForDiff(result.diffNs);
    }
    result.parMatch = contract
      ? parIncludes(result.parContracts, result.contractLabel ?? '')
      : (result.parNsScore === 0 || result.parContracts.length === 0 || result.parContracts.some((c) => /PASS/i.test(c)));
    return result;
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) };
  }
}

export function summarizeFlow(results: FlowBoardResult[]): FlowSummary {
  const ok = results.filter((r) => !r.error);
  const evaluated = ok.length;
  const passOuts = ok.filter((r) => r.passedOut).length;
  const parMatched = ok.filter((r) => r.parMatch).length;
  const imps = ok.map((r) => (r.impVsPar === null ? 0 : Math.abs(r.impVsPar)));
  const diffs = ok.map((r) => (r.diffNs === null ? 0 : Math.abs(r.diffNs)));
  const contracts = ok.filter((r) => r.contract);
  const doubledContracts = contracts.filter((r) => (r.contract?.doubled ?? 0) > 0).length;
  const avgLevel = contracts.length === 0 ? 0 : contracts.reduce((n, r) => n + (r.contract?.level ?? 0), 0) / contracts.length;
  const contractDist: Record<string, number> = {};
  const modeCounts: Record<string, number> = {};
  const states = new Set<string>();
  let fallbackSteps = 0;
  for (const r of ok) {
    const key = r.passedOut ? 'PASS' : `${r.contract?.level ?? 0}${r.contract?.denom ?? ''}${r.contract?.doubled ? 'x' : ''}`;
    contractDist[key] = (contractDist[key] ?? 0) + 1;
    fallbackSteps += r.fallbackSteps ?? 0;
    for (const [m, n] of Object.entries(r.modeCounts ?? {})) modeCounts[m] = (modeCounts[m] ?? 0) + n;
    for (const s of r.stateIds ?? []) states.add(s);
  }
  const totalDecisions = Object.values(modeCounts).reduce((a, b) => a + b, 0);
  return {
    boards: results.length,
    evaluated,
    passOuts,
    parMatched,
    parMatchPct: evaluated === 0 ? 0 : Math.round((parMatched / evaluated) * 1000) / 10,
    meanAbsImp: imps.length === 0 ? 0 : Math.round((imps.reduce((a, b) => a + b, 0) / imps.length) * 100) / 100,
    totalAbsImp: imps.reduce((a, b) => a + b, 0),
    blowupBoards: imps.filter((x) => x >= 8).length,
    meanAbsDiffNs: diffs.length === 0 ? 0 : Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length),
    doubledContracts,
    avgLevel: Math.round(avgLevel * 100) / 100,
    contractDist,
    modeCounts,
    fallbackSteps,
    fallbackRate: totalDecisions === 0 ? 0 : Math.round((fallbackSteps / totalDecisions) * 1000) / 10,
    distinctStates: states.size,
    avgDecisions: evaluated === 0 ? 0 : Math.round((totalDecisions / evaluated) * 100) / 100,
    errors: results.length - ok.length,
  };
}

export interface EvaluateFlowOptions {
  modes?: FlowMode[];
  oppSystem?: LoadedSystem;
}

export async function evaluateFlow(
  system: LoadedSystem,
  boards: FlowBoard[],
  solver: DdsSolver,
  opts: EvaluateFlowOptions = {},
): Promise<FlowReport> {
  const modes = opts.modes && opts.modes.length > 0 ? opts.modes : (['no-opponent', 'with-opponent'] as FlowMode[]);
  const scenarios: FlowScenario[] = [];
  const all: FlowBoardResult[] = [];
  for (const mode of modes) {
    const results: FlowBoardResult[] = [];
    for (const board of boards) {
      results.push(await evaluateFlowBoard(system, board, solver, { mode, oppSystem: mode === 'with-opponent' ? opts.oppSystem : undefined }));
    }
    scenarios.push({ mode, summary: summarizeFlow(results), results });
    all.push(...results);
  }
  return {
    systemId: system.doc.id,
    systemVersion: system.version,
    generatedAt: new Date().toISOString(),
    summary: summarizeFlow(all),
    scenarios,
    results: all,
  };
}
