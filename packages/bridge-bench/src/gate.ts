/**
 * 缺口门禁（设计 08 §6.3）：把基线快照拍平成指标 → 与 gap-gate.json 的 min/max 阈值逐项比较。
 * 纯函数，便于单测；CLI 负责读写文件与退出码。
 */
export interface GateConfig {
  schemaVersion?: number;
  min?: Record<string, number>;
  max?: Record<string, number>;
}

export interface GateViolation {
  metric: string;
  op: 'min' | 'max' | 'missing';
  threshold: number | null;
  actual: number | null;
  message: string;
}

export interface GateResult {
  ok: boolean;
  checked: number;
  violations: GateViolation[];
}

function pct(n: number): number {
  return Math.round(n * 1000) / 10;
}

/** 从基线快照（结构见 baseline.ts BaselineSnapshot）提取门禁指标（百分比为 0-100） */
export function collectGateMetrics(snapshot: unknown): Record<string, number> {
  const snap = (snapshot ?? {}) as Record<string, any>;
  const out: Record<string, number> = {};
  const golden = snap.golden;
  if (golden && typeof golden.total === 'number' && golden.total > 0) {
    out['golden.passedPct'] = pct((golden.passed ?? 0) / golden.total);
    out['golden.fallbackSteps'] = golden.modeCounts?.fallback ?? 0;
  }
  const bb = snap.bridgeBidder;
  if (bb) {
    out['bb.passRate'] = pct(bb.passRate ?? 0);
    out['bb.fallbackRate'] = pct(bb.fallbackRate ?? 0);
    out['bb.errors'] = bb.errors ?? 0;
    out['bb.degraded'] = bb.degraded ?? 0;
    const all = bb.allConventions;
    if (all) {
      out['bb.allConventions.passRate'] = pct(all.passRate ?? 0);
      out['bb.allConventions.fallbackRate'] = pct(all.fallbackRate ?? 0);
    }
  }
  const sp = snap.selfPlay;
  if (sp) {
    out['selfPlay.fallbackRate'] = pct(sp.fallbackRate ?? 0);
    out['selfPlay.noStateShareOfFallback'] = pct(sp.noStateShareOfFallback ?? 0);
    out['selfPlay.errors'] = sp.errors ?? 0;
  }
  const perf = snap.perf;
  if (perf) {
    out['perf.chooseBidMs'] = perf.chooseBidMs ?? 0;
    out['perf.loadSystemMs'] = perf.loadSystemMs ?? 0;
    out['perf.dealMs'] = perf.dealMs ?? 0;
  }
  return out;
}

export function checkGate(snapshot: unknown, gate: GateConfig): GateResult {
  const metrics = collectGateMetrics(snapshot);
  const violations: GateViolation[] = [];
  let checked = 0;
  for (const [metric, threshold] of Object.entries(gate.min ?? {})) {
    checked += 1;
    const actual = metrics[metric];
    if (actual === undefined) {
      violations.push({ metric, op: 'missing', threshold, actual: null, message: `${metric}：快照缺少该指标（要求 ≥ ${threshold}）` });
      continue;
    }
    if (actual < threshold) {
      violations.push({ metric, op: 'min', threshold, actual, message: `${metric}=${actual} 低于下限 ${threshold}` });
    }
  }
  for (const [metric, threshold] of Object.entries(gate.max ?? {})) {
    checked += 1;
    const actual = metrics[metric];
    if (actual === undefined) {
      violations.push({ metric, op: 'missing', threshold, actual: null, message: `${metric}：快照缺少该指标（要求 ≤ ${threshold}）` });
      continue;
    }
    if (actual > threshold) {
      violations.push({ metric, op: 'max', threshold, actual, message: `${metric}=${actual} 超过上限 ${threshold}` });
    }
  }
  return { ok: violations.length === 0, checked, violations };
}
