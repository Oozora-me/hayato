import fs from 'node:fs';
import path from 'node:path';
import {
  nextSeat, parseHand,
  type Call, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import {
  BUILTIN_SYSTEMS, loadSystem, resolveContext, type LoadedSystem,
} from '@hayato/bridge-system';
import { chooseBid, createSession, emptyKnowledge } from '@hayato/bridge-engine';
import { dealConstrained } from '@hayato/bridge-deal';

export type GapKind =
  | 'NO_STATE'
  | 'NO_RULE_FOR_ACCEPTED'
  | 'CONVENTION_DISABLED'
  | 'REQUIRES_OR_WHEN_EXCLUDED'
  | 'PRIORITY_BEAT'
  | 'SOFT_CHOSEN';

export interface BridgeBidderScenario {
  name: string;
  _file?: string;
  hand: string;
  dealer?: string;
  vulnerability?: string;
  seat?: string;
  calls?: Array<string | { call: string }>;
  expect: { call?: string; calls?: string[] };
}

export interface GapReport {
  bridgeBidder?: {
    total: number;
    pass: number;
    fallback: number;
    errors: number;
    modeCounts: Record<string, number>;
    degraded: number;
    byKind: Record<string, number>;
    byFile: Array<{ file: string; total: number; pass: number; fallback: number; passRate: number }>;
    topMissingStates: Array<{ stateId: string; count: number; examples: string[] }>;
    topNoStateAuctions: Array<{ auction: string; count: number; example: string }>;
    topNoRule: Array<{ stateId: string; calls: string[]; count: number; example: string }>;
  };
  selfPlay: {
    deals: number;
    decisions: number;
    fallbacks: number;
    fallbackRate: number;
    noStateFallbacks: number;
    modeCounts: Record<string, number>;
    degraded: number;
    errors: number;
    byState: Array<{ stateId: string; count: number; sampleAuction: string }>;
    topFallbackAuctions: Array<{ auction: string; stateId: string; count: number }>;
  };
}

const SEATS: Seat[] = ['N', 'E', 'S', 'W'];
const VULS: Vulnerability[] = ['None', 'NS', 'EW', 'All'];

export function loadScenarios(bbPath: string): BridgeBidderScenario[] {
  if (!fs.existsSync(bbPath)) return [];
  return JSON.parse(fs.readFileSync(bbPath, 'utf8')) as BridgeBidderScenario[];
}

/** 对拍语料默认位置：环境变量 > 仓库缓存目录 > 临时目录（不把 BridgeBidder 文件入库） */
export function defaultBbPath(): string {
  const candidates = [
    process.env.BB_SCENARIOS,
    path.resolve(process.cwd(), '.cache/bb-corpus/bb-scenarios.json'),
    '/tmp/bb-scenarios.json',
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return candidates[1]!;
}

/** 对 BridgeBidder 场景（本地仅作评测语料，不入库）做失败归因，输出改规则的工作清单 */
export function analyzeBridgeBidder(
  system: LoadedSystem,
  scenarios: BridgeBidderScenario[],
): NonNullable<GapReport['bridgeBidder']> {
  const byKind: Record<string, number> = {};
  const stateMap = new Map<string, { count: number; examples: string[] }>();
  const noStateMap = new Map<string, { count: number; example: string }>();
  const noRuleMap = new Map<string, { calls: Set<string>; count: number; example: string }>();
  const fileMap = new Map<string, { total: number; pass: number; fallback: number }>();
  let pass = 0;
  let total = 0;
  let fallback = 0;
  let errors = 0;
  let degraded = 0;
  const modeCounts: Record<string, number> = {};
  for (const sc of scenarios) {
    const calls = (sc.calls ?? []).map((c) => (typeof c === 'string' ? c : c.call)) as Call[];
    const dealer = (sc.dealer ?? 'N') as Seat;
    const vul = (sc.vulnerability ?? 'None') as Vulnerability;
    let seat = (sc.seat as Seat | undefined) ?? dealer;
    if (sc.seat === undefined) {
      for (let i = 0; i < calls.length; i += 1) seat = nextSeat(seat);
    }
    const accepted = sc.expect.calls ?? (sc.expect.call ? [sc.expect.call] : []);
    total += 1;
    const fileKey = sc._file ?? 'unknown';
    const fstat = fileMap.get(fileKey) ?? { total: 0, pass: 0, fallback: 0 };
    fileMap.set(fileKey, fstat);
    fstat.total += 1;
    let decision;
    try {
      decision = chooseBid({
        system,
        auction: calls,
        dealer,
        vulnerability: vul,
        seat,
        hand: parseHand(sc.hand),
        knowledge: emptyKnowledge(),
      });
    } catch {
      errors += 1;
      byKind['ERROR'] = (byKind['ERROR'] ?? 0) + 1;
      continue;
    }
    modeCounts[decision.mode] = (modeCounts[decision.mode] ?? 0) + 1;
    if (decision.modeDetail?.degraded) degraded += 1;
    if (decision.mode === 'fallback') {
      fallback += 1;
      fstat.fallback += 1;
    }
    if (accepted.length === 0 || accepted.includes(decision.call)) {
      pass += 1;
      fstat.pass += 1;
      continue;
    }
    const ctx = resolveContext(system, calls, dealer, seat as Seat);
    const auctionText = calls.join(' ') || '(open)';
    if (!ctx) {
      byKind.NO_STATE = (byKind.NO_STATE ?? 0) + 1;
      const key = `${auctionText} | ${seat}`;
      const cur = noStateMap.get(key) ?? { count: 0, example: sc.name };
      cur.count += 1;
      noStateMap.set(key, cur);
      continue;
    }
    const rules = ctx.state.state.rules ?? [];
    const forAccepted = rules.filter((r) => r.call !== undefined && accepted.includes(r.call));
    if (forAccepted.length === 0) {
      byKind.NO_RULE_FOR_ACCEPTED = (byKind.NO_RULE_FOR_ACCEPTED ?? 0) + 1;
      const key = ctx.state.id;
      const cur = noRuleMap.get(key) ?? { calls: new Set<string>(), count: 0, example: sc.name };
      cur.count += 1;
      cur.calls.add(accepted.join('/'));
      noRuleMap.set(key, cur);
      continue;
    }
    if (forAccepted.every((r) => r.convention && !system.isConventionEnabled(r.convention))) {
      byKind.CONVENTION_DISABLED = (byKind.CONVENTION_DISABLED ?? 0) + 1;
    } else if (decision.mode === 'fallback') {
      byKind.REQUIRES_OR_WHEN_EXCLUDED = (byKind.REQUIRES_OR_WHEN_EXCLUDED ?? 0) + 1;
    } else if (decision.mode === 'hard') {
      byKind.PRIORITY_BEAT = (byKind.PRIORITY_BEAT ?? 0) + 1;
    } else {
      byKind.SOFT_CHOSEN = (byKind.SOFT_CHOSEN ?? 0) + 1;
    }
    const cur = stateMap.get(ctx.state.id) ?? { count: 0, examples: [] };
    cur.count += 1;
    if (cur.examples.length < 3) cur.examples.push(`${sc.name}（期望 ${accepted.join('/')}，实得 ${decision.call}）`);
    stateMap.set(ctx.state.id, cur);
  }
  const topMissingStates = [...stateMap.entries()]
    .map(([stateId, v]) => ({ stateId, count: v.count, examples: v.examples }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  const topNoStateAuctions = [...noStateMap.entries()]
    .map(([key, v]) => {
      const [auction, ...rest] = key.split(' | ');
      return { auction: auction ?? key, count: v.count, example: `${v.example} @${rest.join('|')}` };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  const topNoRule = [...noRuleMap.entries()]
    .map(([stateId, v]) => ({ stateId, calls: [...v.calls], count: v.count, example: v.example }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  const byFile = [...fileMap.entries()]
    .map(([file, v]) => ({ file, total: v.total, pass: v.pass, fallback: v.fallback, passRate: v.total === 0 ? 0 : v.pass / v.total }))
    .sort((a, b) => a.file.localeCompare(b.file));
  return { total, pass, fallback, errors, modeCounts, degraded, byKind, byFile, topMissingStates, topNoStateAuctions, topNoRule };
}

/** 自对弈抽样：统计我方引擎在无提示随机牌下的 fallback 比例与缺口状态 */
export function analyzeSelfPlay(system: LoadedSystem, deals = 120, baseSeed = 'gap'): GapReport['selfPlay'] {
  let decisions = 0;
  let fallbacks = 0;
  let noStateFallbacks = 0;
  let degraded = 0;
  let errors = 0;
  const modeCounts: Record<string, number> = {};
  const stateMap = new Map<string, { count: number; sample: string }>();
  const auctionMap = new Map<string, { stateId: string; count: number }>();
  for (let i = 0; i < deals; i += 1) {
    const dealer = SEATS[i % 4]!;
    const vulnerability = VULS[i % 4]!;
    const seed = `${baseSeed}-${i}`;
    try {
      const { deal } = dealConstrained({ dealer, vulnerability, seed });
      let session = createSession({
        system, deal, dealer, vulnerability, userSeat: null, mode: 'selfplay', seed,
      });
      let guard = 0;
      while (!session.state.ended && guard < 40) {
        const d = session.suggested();
        if (!d) break;
        decisions += 1;
        modeCounts[d.mode] = (modeCounts[d.mode] ?? 0) + 1;
        if (d.modeDetail?.degraded) degraded += 1;
        if (d.mode === 'fallback') {
          fallbacks += 1;
          const auction = session.state.calls;
          const ctx = resolveContext(system, auction, dealer, d.seat);
          const stateId = ctx?.state.id ?? '(no state)';
          if (stateId === '(no state)') noStateFallbacks += 1;
          const cur = stateMap.get(stateId) ?? { count: 0, sample: auction.join(' ') || '(open)' };
          cur.count += 1;
          stateMap.set(stateId, cur);
          const tail = auction.slice(-4).join(' ') || '(open)';
          const key = `${tail} | ${stateId}`;
          const a = auctionMap.get(key) ?? { stateId, count: 0 };
          a.count += 1;
          auctionMap.set(key, a);
        }
        session = session.autoCall();
        guard += 1;
      }
    } catch {
      errors += 1;
    }
  }
  const byState = [...stateMap.entries()]
    .map(([stateId, v]) => ({ stateId, count: v.count, sampleAuction: v.sample }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  const topFallbackAuctions = [...auctionMap.entries()]
    .map(([key, v]) => {
      const [auction] = key.split(' | ');
      return { auction: auction ?? key, stateId: v.stateId, count: v.count };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  return {
    deals,
    decisions,
    fallbacks,
    fallbackRate: decisions === 0 ? 0 : fallbacks / decisions,
    noStateFallbacks,
    modeCounts,
    degraded,
    errors,
    byState,
    topFallbackAuctions,
  };
}

export function buildGapReport(opts: { bbPath?: string; deals?: number; systemId?: string } = {}): GapReport {
  const doc = BUILTIN_SYSTEMS.find((d) => d.id === (opts.systemId ?? BUILTIN_SYSTEMS[0]!.id)) ?? BUILTIN_SYSTEMS[0]!;
  const system = loadSystem(doc);
  const scenarios = loadScenarios(opts.bbPath ?? defaultBbPath());
  const report: GapReport = {
    selfPlay: analyzeSelfPlay(system, opts.deals ?? 120),
  };
  if (scenarios.length > 0) report.bridgeBidder = analyzeBridgeBidder(system, scenarios);
  return report;
}
