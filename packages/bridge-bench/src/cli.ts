import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_SYSTEMS } from '@hayato/bridge-system';
import { loadGoldenFiles, runGolden } from './golden';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, '..');
const DEFAULT_GOLDEN = path.join(PACKAGE_ROOT, 'golden');

function usage(): void {
  console.log(`bridge-bench — 练习场测试与基准 CLI

用法：
  bridge-bench validate-systems [--system <id>] [--golden <dir>] [--report] [--json]
  bridge-bench corpus-gate --system <id> [--corpus <dir>] [--gate <gate.json>] [--json]   # 阶段 2
  bridge-bench analyze-systems --system <id> [--smt] [--fail-on error]                    # 阶段 3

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

export function main(argv: string[]): number {
  const { opts, positional } = parseArgs(argv);
  const command = positional[0];
  if (!command || opts.help) {
    usage();
    return command ? 0 : 2;
  }
  switch (command) {
    case 'validate-systems':
      return runValidateSystems(opts);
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
  process.exitCode = main(process.argv.slice(2));
}
