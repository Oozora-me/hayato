import fs from 'node:fs';
import path from 'node:path';
import type { Call, Seat, Vulnerability } from '@hayato/bridge-core';
import { isLegalAuction, nextSeat, parseDealPbn } from '@hayato/bridge-core';
import { loadSystem, type LoadedSystem, type SystemDoc, type SystemOverrides } from '@hayato/bridge-system';
import { createSession, type CallDecision, type CallMode } from '@hayato/bridge-engine';

export interface GoldenStep {
  seat?: Seat;
  call: Call;
  ruleId?: string | null;
  alert?: boolean;
  mode?: CallMode;
}
export interface GoldenCase {
  id: string;
  source?: string;
  note?: string;
  dealer: Seat;
  vulnerability: Vulnerability;
  overrides?: SystemOverrides;
  deal: string;
  /** 中途局面：先按顺序走完 prefix（仅校验合法性并加入叫牌序列），再逐步断言 expected */
  prefix?: Call[];
  /** true 时允许 expected 只覆盖到中途（不要求叫牌结束）；自动黄金用 */
  stopAfter?: boolean;
  expected: GoldenStep[];
}
export interface GoldenFile {
  schemaVersion: number;
  system: string;
  overrides?: SystemOverrides;
  cases: GoldenCase[];
}

export interface LoadedGoldenFile {
  file: string;
  data: GoldenFile;
}

export function loadGoldenFiles(dir: string): LoadedGoldenFile[] {
  if (!fs.existsSync(dir)) return [];
  const out: LoadedGoldenFile[] = [];
  const walk = (d: string) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.json')) {
        const data = JSON.parse(fs.readFileSync(full, 'utf8')) as GoldenFile;
        // 黄金目录同时存放其他基准文件（如 flow-boards.json），只加载带 cases 的黄金文件
        if (!data || !Array.isArray((data as GoldenFile).cases)) continue;
        out.push({ file: full, data });
      }
    }
  };
  walk(dir);
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

export interface CaseResult {
  file: string;
  id: string;
  pass: boolean;
  steps: number;
  failure?: string;
}

export interface GoldenRunResult {
  results: CaseResult[];
  passed: number;
  failed: number;
  hitRuleIds: string[];
  uncoveredRuleIds: string[];
  modeCounts: Record<string, number>;
}

function fmtDecision(d: CallDecision): string {
  return `${d.call}（rule=${d.ruleId ?? 'null'} mode=${d.mode} alert=${d.alert?.required ? 'true' : 'false'}）`;
}

export function runGoldenCase(doc: SystemDoc, caseDef: GoldenCase, file = ''): CaseResult {
  try {
    const parsed = parseDealPbn(caseDef.deal);
    if (parsed.errors.length > 0) return { file, id: caseDef.id, pass: false, steps: 0, failure: `牌局非法：${parsed.errors[0]}` };
    const system: LoadedSystem = loadSystem(doc, { overrides: caseDef.overrides });
    let session = createSession({
      system, deal: parsed.deal, dealer: caseDef.dealer, vulnerability: caseDef.vulnerability,
      userSeat: null, mode: 'selfplay', seed: caseDef.id,
    });
    const prefix = caseDef.prefix ?? [];
    if (prefix.length > 0) {
      if (!isLegalAuction(prefix, caseDef.dealer)) {
        return { file, id: caseDef.id, pass: false, steps: 0, failure: `prefix 不是合法叫牌序列：${prefix.join(' ')}` };
      }
      try {
        for (const call of prefix) session = session.apply(call);
      } catch (error) {
        return { file, id: caseDef.id, pass: false, steps: 0, failure: `prefix 应用失败：${error instanceof Error ? error.message : String(error)}` };
      }
    }
    let matched = 0;
    for (let i = 0; i < caseDef.expected.length; i += 1) {
      const exp = caseDef.expected[i]!;
      if (session.state.ended) {
        return { file, id: caseDef.id, pass: false, steps: matched, failure: `期望第 ${i + 1} 步 ${exp.call}，但叫牌已结束` };
      }
      if (session.state.gap) {
        return { file, id: caseDef.id, pass: false, steps: matched, failure: `第 ${i + 1} 步前引擎 no-match：${session.state.gap.message}` };
      }
      session = session.autoCall();
      const got = session.state.decisions[session.state.decisions.length - 1]!;
      const seat = nextSeat(caseDef.dealer, prefix.length + i);
      const problems: string[] = [];
      if (exp.seat && exp.seat !== got.seat) problems.push(`座位 ${got.seat} ≠ ${exp.seat}`);
      if (got.seat !== seat) problems.push(`轮次座位应为 ${seat}，实际 ${got.seat}`);
      if (got.call !== exp.call) problems.push(`叫品 ${got.call} ≠ ${exp.call}`);
      if ('ruleId' in exp && exp.ruleId !== undefined && got.ruleId !== exp.ruleId) problems.push(`ruleId ${String(got.ruleId)} ≠ ${String(exp.ruleId)}`);
      if (exp.alert !== undefined && Boolean(got.alert?.required) !== exp.alert) problems.push(`alert ${Boolean(got.alert?.required)} ≠ ${exp.alert}`);
      if (exp.mode !== undefined && got.mode !== exp.mode) problems.push(`mode ${got.mode} ≠ ${exp.mode}`);
      if (problems.length > 0) {
        return {
          file, id: caseDef.id, pass: false, steps: matched,
          failure: `第 ${i + 1} 步不符：${problems.join('；')}；实际 ${fmtDecision(got)}；explain：${got.explain}`,
        };
      }
      matched += 1;
    }
    if (!session.state.ended && !caseDef.stopAfter) {
      return { file, id: caseDef.id, pass: false, steps: matched, failure: '期望用例已结束，但叫牌仍在继续' };
    }
    return { file, id: caseDef.id, pass: true, steps: matched };
  } catch (error) {
    return { file, id: caseDef.id, pass: false, steps: 0, failure: error instanceof Error ? error.message : String(error) };
  }
}

export function runGolden(docs: readonly SystemDoc[], files: LoadedGoldenFile[], opts?: { systemId?: string }): GoldenRunResult {
  const results: CaseResult[] = [];
  const hit = new Set<string>();
  const modeCounts: Record<string, number> = {};
  const coveredBySystem = new Map<string, Set<string>>();
  for (const { file, data } of files) {
    if (opts?.systemId && data.system !== opts.systemId) continue;
    const doc = docs.find((d) => d.id === data.system);
    if (!doc) {
      for (const c of data.cases) results.push({ file, id: c.id, pass: false, steps: 0, failure: `找不到体系 ${data.system}` });
      continue;
    }
    const mergedOverrides = data.overrides;
    for (const c of data.cases) {
      const def: GoldenCase = { ...c, ...(c.overrides || mergedOverrides ? { overrides: { config: { ...(data.overrides?.config ?? {}), ...(c.overrides?.config ?? {}) }, conventions: { ...(data.overrides?.conventions ?? {}), ...(c.overrides?.conventions ?? {}) } } } : {}) };
      const res = runGoldenCase(doc, def, file);
      results.push(res);
      if (res.pass) {
        const set = coveredBySystem.get(doc.id) ?? new Set<string>();
        for (const step of def.expected) {
          if (step.ruleId) {
            hit.add(step.ruleId);
            set.add(step.ruleId);
            modeCounts[step.mode ?? 'unknown'] = (modeCounts[step.mode ?? 'unknown'] ?? 0) + 1;
          } else if (step.mode) {
            modeCounts[step.mode] = (modeCounts[step.mode] ?? 0) + 1;
          }
        }
        coveredBySystem.set(doc.id, set);
      }
    }
  }
  const uncovered = new Set<string>();
  for (const doc of docs) {
    if (opts?.systemId && doc.id !== opts.systemId) continue;
    const hitSet = coveredBySystem.get(doc.id) ?? new Set<string>();
    const loaded = loadSystem(doc);
    for (const ruleId of loaded.rulesById.keys()) if (!hitSet.has(ruleId)) uncovered.add(ruleId);
  }
  const passed = results.filter((r) => r.pass).length;
  return {
    results,
    passed,
    failed: results.length - passed,
    hitRuleIds: [...hit].sort(),
    uncoveredRuleIds: [...uncovered].sort(),
    modeCounts,
  };
}
