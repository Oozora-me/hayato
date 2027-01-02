import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_SYSTEMS } from '@hayato/bridge-system';
import { loadGoldenFiles, runGolden, runGoldenCase } from './golden';
import { buildGapReport, defaultBbPath } from './gaps';
import { collectBaseline, diffBaselines, renderDiff, writeBaselineSnapshot, type BaselineSnapshot } from './baseline';
import { generateAutoGolden } from './autogolden';
import { checkGate, type GateConfig } from './gate';
import { evaluateFlow, generateFlowBoards, type FlowBoard, type FlowMode } from './flow';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, '..');
const DEFAULT_GOLDEN = path.join(PACKAGE_ROOT, 'golden');

function usage(): void {
  console.log(`bridge-bench — 练习场测试与基准 CLI

用法：
  bridge-bench validate-systems [--system <id>] [--golden <dir>] [--report] [--json]
  bridge-bench corpus-gate --system <id> [--corpus <dir>] [--gate <gate.json>] [--json]   # 阶段 2
  bridge-bench analyze-systems --system <id> [--smt] [--fail-on error]                    # 阶段 3
  bridge-bench gap-report [--bb <scenarios.json>] [--deals <n>] [--json]                 # 缺口归因（规则覆盖）
  bridge-bench baseline [--out <file>] [--bb <scenarios.json>] [--deals <n>] [--json]    # 采集基线快照（质量 + 性能）
  bridge-bench baseline-diff <base.json> <next.json> [--json]                            # 对比两份基线快照
  bridge-bench autogolden [--system <id>] [--out <file>] [--run] [--json]                # 自动黄金生成器（正例回归）
  bridge-bench gate <snapshot.json> --gate <gap-gate.json> [--json]                      # 门禁：阈值不达标退出码 1
  bridge-bench flow-eval [--file <boards.json>] [--boards <n>] [--modes no-opponent,with-opponent] [--out <report.json>] [--json]  # 全流程 + 双明手对照

退出码：0 全过；1 有失败；2 输入/环境错误`);
}

function parseArgs(argv: string[]): { opts: Record<string, string | boolean>; positional: string[] } {
  const opts: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        opts[key] = next;
        i += 1;
      } else {
        opts[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { opts, positional };
}

function runBaseline(opts: Record<string, string | boolean>): number {
  const bbPath = typeof opts.bb === 'string' ? opts.bb : defaultBbPath();
  const deals = typeof opts.deals === 'string' ? Number(opts.deals) : 120;
  const snapshot = collectBaseline({
    bbPath,
    deals: Number.isFinite(deals) ? deals : 120,
    goldenDir: typeof opts.golden === 'string' ? opts.golden : undefined,
  });
  if (typeof opts.out === 'string') writeBaselineSnapshot(snapshot, opts.out);
  if (opts.json) {
    console.log(JSON.stringify(snapshot, null, 2));
    return 0;
  }
  const bb = snapshot.bridgeBidder;
  console.log(`基线快照：${snapshot.system.id} v${snapshot.system.version}（${snapshot.system.mainStates} 主状态 + ${snapshot.system.sharedStates} 共享状态 / ${snapshot.system.rules} 规则）`);
  console.log(`黄金集：${snapshot.golden.passed}/${snapshot.golden.total} 通过，模式分布 ${JSON.stringify(snapshot.golden.modeCounts)}，覆盖规则 ${snapshot.golden.coveredRules}，未覆盖 ${snapshot.golden.uncoveredRules}`);
  if (bb) {
    console.log(`BridgeBidder：默认 ${bb.pass}/${bb.total}（${(bb.passRate * 100).toFixed(1)}%，fallback ${bb.fallback} = ${(bb.fallbackRate * 100).toFixed(1)}%，错误 ${bb.errors}）；全约定叫 ${bb.allConventions.pass}/${bb.total}（${(bb.allConventions.passRate * 100).toFixed(1)}%）`);
    console.log(`失败归因：${JSON.stringify(bb.byKind)}`);
  } else {
    console.log('BridgeBidder：未找到对拍语料（可用 node scripts/fetch-bb-corpus.mjs 准备，或 --bb 指定）');
  }
  console.log(`自对弈：${snapshot.selfPlay.deals} 副 / ${snapshot.selfPlay.decisions} 叫品，fallback ${snapshot.selfPlay.fallbacks}（${(snapshot.selfPlay.fallbackRate * 100).toFixed(1)}%），其中无状态 ${snapshot.selfPlay.noStateFallbacks}（占 fallback ${(snapshot.selfPlay.noStateShareOfFallback * 100).toFixed(1)}%），异常 ${snapshot.selfPlay.errors}`);
  console.log(`性能：loadSystem ${snapshot.perf.loadSystemMs}ms / chooseBid ${snapshot.perf.chooseBidMs}ms / 约束发牌 ${snapshot.perf.dealMs}ms（平均 ${snapshot.perf.dealAttemptsAvg} 次尝试）`);
  if (typeof opts.out === 'string') console.log(`已写入：${opts.out}`);
  return 0;
}

function runBaselineDiff(opts: Record<string, string | boolean>, positional: string[]): number {
  const basePath = typeof opts.base === 'string' ? opts.base : positional[1];
  const nextPath = typeof opts.next === 'string' ? opts.next : positional[2];
  if (!basePath || !nextPath) {
    console.error('用法：bridge-bench baseline-diff <base.json> <next.json>');
    return 2;
  }
  try {
    const base = JSON.parse(fs.readFileSync(basePath, 'utf8')) as BaselineSnapshot;
    const next = JSON.parse(fs.readFileSync(nextPath, 'utf8')) as BaselineSnapshot;
    const rows = diffBaselines(base, next);
    console.log(opts.json ? JSON.stringify(rows, null, 2) : renderDiff(rows));
    return 0;
  } catch (error) {
    console.error(`读取基线失败：${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

function runGapReport(opts: Record<string, string | boolean>): number {
  const bbPath = typeof opts.bb === 'string' ? opts.bb : defaultBbPath();
  const deals = typeof opts.deals === 'string' ? Number(opts.deals) : 120;
  const report = buildGapReport({ bbPath, deals: Number.isFinite(deals) ? deals : 120 });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }
  const bb = report.bridgeBidder;
  if (bb) {
    console.log(`【对照语料】${bb.pass}/${bb.total} 通过（${((bb.pass / bb.total) * 100).toFixed(1)}%）`);
    console.log(`失败归因：${JSON.stringify(bb.byKind)}`);
    console.log('无状态局面（top）：');
    for (const row of bb.topNoStateAuctions.slice(0, 8)) console.log(`  ${String(row.count).padStart(3)} × ${row.auction}  （例：${row.example}）`);
    console.log('状态存在但缺少接受叫品的规则（top）：');
    for (const row of bb.topNoRule.slice(0, 8)) console.log(`  ${String(row.count).padStart(3)} × ${row.stateId} 缺 ${row.calls.join(',')}（例：${row.example}）`);
    console.log('规则存在但未命中/被覆盖最多的状态（top）：');
    for (const row of bb.topMissingStates.slice(0, 8)) console.log(`  ${String(row.count).padStart(3)} × ${row.stateId}  ${row.examples[0] ?? ''}`);
  } else {
    console.log('（未找到 BridgeBidder 场景文件，跳过对照语料）');
  }
  const sp = report.selfPlay;
  console.log(`\n【自对弈抽样】${sp.deals} 副 / ${sp.decisions} 个叫品，fallback ${sp.fallbacks}（${(sp.fallbackRate * 100).toFixed(1)}%），异常 ${sp.errors}`);
  console.log('fallback 最多的状态：');
  for (const row of sp.byState.slice(0, 10)) console.log(`  ${String(row.count).padStart(3)} × ${row.stateId}  （例：${row.sampleAuction}）`);
  console.log('fallback 最多的局面尾段：');
  for (const row of sp.topFallbackAuctions.slice(0, 10)) console.log(`  ${String(row.count).padStart(3)} × [${row.auction}] @${row.stateId}`);
  return 0;
}

function runValidateSystems(opts: Record<string, string | boolean>): number {
  const goldenDir = typeof opts.golden === 'string' ? path.resolve(opts.golden) : DEFAULT_GOLDEN;
  const systemId = typeof opts.system === 'string' ? opts.system : undefined;
  const files = loadGoldenFiles(goldenDir);
  if (files.length === 0) {
    console.error(`未找到黄金集文件：${goldenDir}`);
    return 2;
  }
  const docs = BUILTIN_SYSTEMS;
  if (systemId && !docs.some((d) => d.id === systemId)) {
    console.error(`找不到预置体系：${systemId}`);
    return 2;
  }
  const result = runGolden(docs, files, { systemId });
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const r of result.results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id}（${r.steps} 步）${r.failure ? `\n    ${r.failure}` : ''}`);
    }
    console.log(`\n黄金集：${result.passed}/${result.results.length} 通过；fallback/其他模式分布：${JSON.stringify(result.modeCounts)}`);
    if (opts.report) {
      console.log(`命中规则：${result.hitRuleIds.length} 条；未覆盖规则：${result.uncoveredRuleIds.length} 条`);
      if (result.uncoveredRuleIds.length > 0) console.log(`  未覆盖：${result.uncoveredRuleIds.join(', ')}`);
    }
  }
  return result.failed > 0 ? 1 : 0;
}

function runAutoGolden(opts: Record<string, string | boolean>): number {
  const systemId = typeof opts.system === 'string' ? opts.system : undefined;
  const doc = BUILTIN_SYSTEMS.find((d) => d.id === (systemId ?? BUILTIN_SYSTEMS[0]!.id)) ?? BUILTIN_SYSTEMS[0]!;
  const result = generateAutoGolden(doc);
  if (typeof opts.out === 'string') {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, `${JSON.stringify({
      schemaVersion: 1, system: doc.id, generatedBy: 'autogolden', cases: result.cases,
    }, null, 2)}\n`);
  }
  let runInfo: { passed: number; total: number; failures: string[] } | null = null;
  if (opts.run) {
    const failures: string[] = [];
    let passed = 0;
    for (const c of result.cases) {
      const r = runGoldenCase(doc, c, 'auto');
      if (r.pass) passed += 1;
      else failures.push(`${c.id}: ${r.failure}`);
    }
    runInfo = { passed, total: result.cases.length, failures };
  }
  if (opts.json) {
    console.log(JSON.stringify({ ...result, ...(runInfo ? { run: runInfo } : {}) }, null, 2));
  } else {
    console.log(`自动黄金：${doc.id} 候选规则 ${result.stats.candidateRules}，生成 ${result.stats.generated}，跳过 ${result.stats.skipped}，覆盖率 ${result.stats.coveragePct}%`);
    console.log(`跳过原因：${JSON.stringify(result.stats.byReason)}`);
    if (runInfo) console.log(`回归运行：${runInfo.passed}/${runInfo.total} 通过${runInfo.failures.length ? `；失败：${runInfo.failures.slice(0, 5).join(' | ')}` : ''}`);
  }
  return runInfo && runInfo.failures.length > 0 ? 1 : 0;
}

function runGate(opts: Record<string, string | boolean>, positional: string[]): number {
  const snapPath = typeof opts.snapshot === 'string' ? opts.snapshot : positional[1];
  const gatePath = typeof opts.gate === 'string' ? opts.gate : 'gap-gate.json';
  if (!snapPath) {
    console.error('用法：bridge-bench gate <snapshot.json> --gate <gap-gate.json>');
    return 2;
  }
  try {
    const snapshot = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    const gate = JSON.parse(fs.readFileSync(gatePath, 'utf8')) as GateConfig;
    const result = checkGate(snapshot, gate);
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(`门禁通过：${result.checked} 项阈值全部满足`);
    } else {
      console.log(`门禁未通过：${result.violations.length}/${result.checked} 项不达标`);
      for (const v of result.violations) console.log(`  ✗ ${v.message}`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(`门禁读取失败：${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}

async function runFlowEval(opts: Record<string, string | boolean>): Promise<number> {
  const systemDoc = BUILTIN_SYSTEMS.find((d) => d.id === 'two-over-one-gf') ?? BUILTIN_SYSTEMS[0]!;
  const { loadSystem } = await import('@hayato/bridge-system');
  const system = loadSystem(systemDoc);
  let boards: FlowBoard[];
  const file = typeof opts.file === 'string' ? opts.file : path.join(DEFAULT_GOLDEN, 'two-over-one-gf/flow-boards.json');
  if (typeof opts.file === 'string' || fs.existsSync(file)) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as FlowBoard[] | { boards: FlowBoard[] };
    boards = Array.isArray(raw) ? raw : raw.boards;
    if (typeof opts.boards === 'string') boards = boards.slice(0, Number(opts.boards));
  } else {
    boards = generateFlowBoards(typeof opts.boards === 'string' ? Number(opts.boards) : 12, typeof opts.seed === 'string' ? opts.seed : 'flow');
  }
  const { createNodeSolver } = await import('@hayato/bridge-solver');
  let solver;
  try {
    solver = await createNodeSolver();
  } catch (error) {
    console.error(`无法加载双明手求解器（bridge-dds）：${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const modeFlag = typeof opts.modes === 'string' ? opts.modes : undefined;
  const modes = (modeFlag ? modeFlag.split(',') : ['no-opponent', 'with-opponent'])
    .map((m) => m.trim()).filter(Boolean) as FlowMode[];
  const report = await evaluateFlow(system, boards, solver, { modes });
  if (typeof opts.out === 'string') {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`全流程双明手对照：${system.doc.id} v${system.version}，固定牌 ${boards.length} 副 × ${modes.length} 场景（评估 ${report.summary.evaluated}，错误 ${report.summary.errors}）`);
    for (const sc of report.scenarios) {
      const s = sc.summary;
      console.log(`【${sc.mode === 'no-opponent' ? '无对手（EW 自动 Pass）' : '有敌手（NS/EW 均引擎）'}】`);
      console.log(`  定约分布：${JSON.stringify(s.contractDist)}；Pass out ${s.passOuts}，加倍 ${s.doubledContracts}，平均阶数 ${s.avgLevel}，平均叫品 ${s.avgDecisions}`);
      console.log(`  PAR 命中：${s.parMatched}/${s.evaluated}（${s.parMatchPct}%）；平均偏差 ${s.meanAbsImp} IMP（总 ${s.totalAbsImp}），大输(≥8 IMP) ${s.blowupBoards} 副`);
      console.log(`  fallback：${s.fallbackSteps} 步（${s.fallbackRate}%），模式分布 ${JSON.stringify(s.modeCounts)}，访问状态 ${s.distinctStates} 个`);
    }
    const topErrors = report.results.filter((r) => r.error);
    if (topErrors.length > 0) {
      console.log(`错误（${topErrors.length}）：`);
      for (const r of topErrors.slice(0, 10)) console.log(`  ${r.mode}/${r.id} ${r.error}`);
    }
    const blow = report.results.filter((r) => !r.error && Math.abs(r.impVsPar ?? 0) >= 8).sort((a, b) => Math.abs(b.impVsPar ?? 0) - Math.abs(a.impVsPar ?? 0));
    if (blow.length > 0) {
      console.log(`大输牌（≥8 IMP，共 ${blow.length}，列前 15）：`);
      for (const r of blow.slice(0, 15)) console.log(`  [${r.mode}] ${r.id} ${r.dealer}/${r.vulnerability} ${r.contractLabel} vs PAR ${r.parContracts.join('/')} → ${r.impVsPar} IMP`);
    }
    if (typeof opts.out === 'string') console.log(`已写入：${opts.out}`);
  }
  return report.summary.errors > 0 ? 1 : 0;
}

export async function main(argv: string[]): Promise<number> {
  const { opts, positional } = parseArgs(argv);
  const command = positional[0];
  if (!command || opts.help) {
    usage();
    return command ? 0 : 2;
  }
  switch (command) {
    case 'validate-systems':
      return runValidateSystems(opts);
    case 'gap-report':
      return runGapReport(opts);
    case 'baseline':
      return runBaseline(opts);
    case 'baseline-diff':
      return runBaselineDiff(opts, positional);
    case 'autogolden':
      return runAutoGolden(opts);
    case 'gate':
      return runGate(opts, positional);
    case 'flow-eval':
      return runFlowEval(opts);
    case 'corpus-gate':
    case 'analyze-systems':
      console.error(`${command} 尚未实现（按 P04 排期：corpus-gate 阶段 2、analyze-systems 阶段 3）`);
      return 2;
    default:
      console.error(`未知命令：${command}`);
      usage();
      return 2;
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  Promise.resolve(main(process.argv.slice(2))).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
}
