import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHand } from '@hayato/bridge-core';
import {
  BUILTIN_SYSTEMS, loadSystem, type LoadedSystem, type SystemDoc,
} from '@hayato/bridge-system';
import { chooseBid, emptyKnowledge } from '@hayato/bridge-engine';
import { dealConstrained } from '@hayato/bridge-deal';
import {
  analyzeBridgeBidder, analyzeSelfPlay, defaultBbPath, loadScenarios,
} from './gaps';
import { loadGoldenFiles, runGolden } from './golden';

const GOLDEN_DIR = fileURLToPath(new URL('../golden', import.meta.url));

export interface BaselineSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  system: {
    id: string;
    name: string;
    version: number;
    mainStates: number;
    sharedStates: number;
    rules: number;
    conventions: number;
    conventionsEnabled: number;
  };
  golden: {
    passed: number;
    total: number;
    failed: number;
    modeCounts: Record<string, number>;
    coveredRules: number;
    uncoveredRules: number;
  };
  bridgeBidder: {
    total: number;
    pass: number;
    passRate: number;
    fallback: number;
    fallbackRate: number;
    errors: number;
    degraded: number;
    modeCounts: Record<string, number>;
    byKind: Record<string, number>;
    byFile: Array<{ file: string; total: number; pass: number; passRate: number }>;
    allConventions: {
      pass: number;
      passRate: number;
      fallback: number;
      fallbackRate: number;
      errors: number;
      degraded: number;
      modeCounts: Record<string, number>;
      byKind: Record<string, number>;
    };
  } | null;
  selfPlay: {
    deals: number;
    decisions: number;
    fallbacks: number;
    fallbackRate: number;
    noStateFallbacks: number;
    noStateShareOfFallback: number;
    degraded: number;
    modeCounts: Record<string, number>;
    errors: number;
  };
  perf: {
    loadSystemMs: number;
    chooseBidMs: number;
    dealMs: number;
    dealAttemptsAvg: number;
  };
}

export interface BaselineOptions {
  bbPath?: string;
  deals?: number;
  goldenDir?: string;
  systemId?: string;
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function systemStats(doc: SystemDoc) {
  const mainStates = (doc.trees ?? []).flatMap((t) => t.states ?? []);
  const sharedStates = Object.values(doc.sharedTrees ?? {}).flatMap((t) => t.states ?? []);
  const rules = [...mainStates, ...sharedStates].reduce((n, s) => n + (s.rules?.length ?? 0), 0);
  const conventions = Object.values(doc.conventions ?? {});
  return {
    id: doc.id,
    name: doc.name,
    version: doc.version,
    mainStates: mainStates.length,
    sharedStates: sharedStates.length,
    rules,
    conventions: conventions.length,
    conventionsEnabled: conventions.filter((c) => c.enabled).length,
  };
}

function allConventionsEnabled(doc: SystemDoc): Record<string, boolean> {
  return Object.fromEntries(Object.keys(doc.conventions ?? {}).map((k) => [k, true]));
}

/** 采集一份可对比的基线快照（引擎质量 + 黄金集 + 自对弈 + 性能）；用于大改前后逐项对照 */
export function collectBaseline(opts: BaselineOptions = {}): BaselineSnapshot {
  const doc = BUILTIN_SYSTEMS.find((d) => d.id === (opts.systemId ?? BUILTIN_SYSTEMS[0]!.id)) ?? BUILTIN_SYSTEMS[0]!;
  const system = loadSystem(doc);
  const stats = systemStats(doc);

  // 性能：loadSystem / chooseBid / 约束发牌
  const loadStart = performance.now();
  for (let i = 0; i < 5; i += 1) loadSystem(doc);
  const loadSystemMs = (performance.now() - loadStart) / 5;

  const hand = parseHand('AKQ52.KQ2.QJ4.32');
  const bidStart = performance.now();
  const BID_ITER = 200;
  for (let i = 0; i < BID_ITER; i += 1) {
    chooseBid({
      system, auction: ['1S', 'P', '2C', 'P'], dealer: 'N', vulnerability: 'None', seat: 'N', hand,
      knowledge: emptyKnowledge(),
    });
  }
  const chooseBidMs = (performance.now() - bidStart) / BID_ITER;

  const DEAL_ITER = 10;
  let dealMsTotal = 0;
  let attemptsTotal = 0;
  for (let i = 0; i < DEAL_ITER; i += 1) {
    const t = performance.now();
    const res = dealConstrained({
      dealer: 'N', vulnerability: 'None', seed: `baseline-perf-${i}`,
      seats: { S: { kind: 'hcp', min: 15, max: 17 } }, maxAttempts: 50_000,
    });
    dealMsTotal += performance.now() - t;
    attemptsTotal += res.attempts;
  }

  // 黄金集
  const goldenFiles = loadGoldenFiles(opts.goldenDir ?? GOLDEN_DIR);
  const goldenRun = runGolden(BUILTIN_SYSTEMS, goldenFiles, { systemId: opts.systemId });
  const golden = {
    passed: goldenRun.passed,
    total: goldenRun.results.length,
    failed: goldenRun.failed,
    modeCounts: goldenRun.modeCounts,
    coveredRules: goldenRun.hitRuleIds.length,
    uncoveredRules: goldenRun.uncoveredRuleIds.length,
  };

  // BridgeBidder 对拍语料（不入库；找不到时 bridgeBidder 为 null）
  const scenarios = loadScenarios(opts.bbPath ?? defaultBbPath());
  let bridgeBidder: BaselineSnapshot['bridgeBidder'] = null;
  if (scenarios.length > 0) {
    const base = analyzeBridgeBidder(system, scenarios);
    const allSystem: LoadedSystem = loadSystem(doc, { overrides: { conventions: allConventionsEnabled(doc) } });
    const all = analyzeBridgeBidder(allSystem, scenarios);
    bridgeBidder = {
      total: base.total,
      pass: base.pass,
      passRate: base.total === 0 ? 0 : base.pass / base.total,
      fallback: base.fallback,
      fallbackRate: base.total === 0 ? 0 : base.fallback / base.total,
      errors: base.errors,
      degraded: base.degraded,
      modeCounts: base.modeCounts,
      byKind: base.byKind,
      byFile: base.byFile.map((f) => ({ file: f.file, total: f.total, pass: f.pass, passRate: f.passRate })),
      allConventions: {
        pass: all.pass,
        passRate: all.total === 0 ? 0 : all.pass / all.total,
        fallback: all.fallback,
        fallbackRate: all.total === 0 ? 0 : all.fallback / all.total,
        errors: all.errors,
        degraded: all.degraded,
        modeCounts: all.modeCounts,
        byKind: all.byKind,
      },
    };
  }

  const sp = analyzeSelfPlay(system, opts.deals ?? 120);
  const selfPlay = {
    deals: sp.deals,
    decisions: sp.decisions,
    fallbacks: sp.fallbacks,
    fallbackRate: sp.fallbackRate,
    noStateFallbacks: sp.noStateFallbacks,
    noStateShareOfFallback: sp.fallbacks === 0 ? 0 : sp.noStateFallbacks / sp.fallbacks,
    degraded: sp.degraded,
    modeCounts: sp.modeCounts,
    errors: sp.errors,
  };

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    system: stats,
    golden,
    bridgeBidder,
    selfPlay,
    perf: {
      loadSystemMs: round(loadSystemMs, 2),
      chooseBidMs: round(chooseBidMs, 3),
      dealMs: round(dealMsTotal / DEAL_ITER, 2),
      dealAttemptsAvg: round(attemptsTotal / DEAL_ITER, 1),
    },
  };
}

export interface BaselineDiffRow {
  metric: string;
  unit: 'count' | 'percent' | 'ms';
  base: number | null;
  next: number | null;
  delta: number | null;
}

function pct(n: number): number {
  return round(n * 100, 1);
}

/** 把快照拍平成可对比的指标表；百分比指标以 0-100 表示 */
export function flattenBaseline(snap: BaselineSnapshot): Array<{ metric: string; unit: BaselineDiffRow['unit']; value: number | null }> {
  const rows: Array<{ metric: string; unit: BaselineDiffRow['unit']; value: number | null }> = [
    { metric: 'system.mainStates', unit: 'count', value: snap.system.mainStates },
    { metric: 'system.rules', unit: 'count', value: snap.system.rules },
    { metric: 'system.conventionsEnabled', unit: 'count', value: snap.system.conventionsEnabled },
    { metric: 'golden.passed', unit: 'count', value: snap.golden.passed },
    { metric: 'golden.total', unit: 'count', value: snap.golden.total },
    { metric: 'golden.fallbackSteps', unit: 'count', value: snap.golden.modeCounts.fallback ?? 0 },
    { metric: 'selfPlay.decisions', unit: 'count', value: snap.selfPlay.decisions },
    { metric: 'selfPlay.fallbacks', unit: 'count', value: snap.selfPlay.fallbacks },
    { metric: 'selfPlay.fallbackRate', unit: 'percent', value: pct(snap.selfPlay.fallbackRate) },
    { metric: 'selfPlay.noStateFallbacks', unit: 'count', value: snap.selfPlay.noStateFallbacks },
    { metric: 'selfPlay.degraded', unit: 'count', value: snap.selfPlay.degraded },
    { metric: 'perf.loadSystemMs', unit: 'ms', value: snap.perf.loadSystemMs },
    { metric: 'perf.chooseBidMs', unit: 'ms', value: snap.perf.chooseBidMs },
    { metric: 'perf.dealMs', unit: 'ms', value: snap.perf.dealMs },
    { metric: 'perf.dealAttemptsAvg', unit: 'count', value: snap.perf.dealAttemptsAvg },
  ];
  if (snap.bridgeBidder) {
    rows.push(
      { metric: 'bb.pass', unit: 'count', value: snap.bridgeBidder.pass },
      { metric: 'bb.total', unit: 'count', value: snap.bridgeBidder.total },
      { metric: 'bb.passRate', unit: 'percent', value: pct(snap.bridgeBidder.passRate) },
      { metric: 'bb.fallbackRate', unit: 'percent', value: pct(snap.bridgeBidder.fallbackRate) },
      { metric: 'bb.errors', unit: 'count', value: snap.bridgeBidder.errors },
      { metric: 'bb.degraded', unit: 'count', value: snap.bridgeBidder.degraded },
      { metric: 'bb.allConventions.passRate', unit: 'percent', value: pct(snap.bridgeBidder.allConventions.passRate) },
      { metric: 'bb.allConventions.fallbackRate', unit: 'percent', value: pct(snap.bridgeBidder.allConventions.fallbackRate) },
    );
  }
  return rows;
}

export function diffBaselines(base: BaselineSnapshot, next: BaselineSnapshot): BaselineDiffRow[] {
  const a = new Map(flattenBaseline(base).map((r) => [r.metric, r]));
  const b = new Map(flattenBaseline(next).map((r) => [r.metric, r]));
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return keys.map((metric) => {
    const ra = a.get(metric);
    const rb = b.get(metric);
    const va = ra?.value ?? null;
    const vb = rb?.value ?? null;
    const unit = ra?.unit ?? rb?.unit ?? 'count';
    const delta = va !== null && vb !== null ? round(vb - va, unit === 'ms' ? 2 : 1) : null;
    return { metric, unit, base: va, next: vb, delta };
  });
}

export function renderDiff(rows: BaselineDiffRow[]): string {
  const lines: string[] = [];
  const width = Math.max(...rows.map((r) => r.metric.length), 10);
  lines.push(`${'metric'.padEnd(width)}  ${'base'.padStart(9)}  ${'next'.padStart(9)}  ${'delta'.padStart(9)}`);
  for (const r of rows) {
    const suffix = r.unit === 'percent' ? '%' : r.unit === 'ms' ? 'ms' : '';
    const fmt = (v: number | null) => (v === null ? '—' : `${v}${suffix}`);
    const d = r.delta === null ? '—' : `${r.delta > 0 ? '+' : ''}${r.delta}${suffix}`;
    lines.push(`${r.metric.padEnd(width)}  ${fmt(r.base).padStart(9)}  ${fmt(r.next).padStart(9)}  ${d.padStart(9)}`);
  }
  return lines.join('\n');
}

export function writeBaselineSnapshot(snapshot: BaselineSnapshot, outPath: string): void {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`);
}
