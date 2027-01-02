/**
 * 牌型类别基准（用户要求：每类牌型 100 副测试）。
 * 使用练习场同一套快捷模板（6 类 / 38 个条件），每个条件生成 100 副完整牌：
 * 1) 发牌合法性：52 张不重复、每家 13 张、所有约束满足；
 * 2) 无对手（NS 引擎、EW 自动 Pass）与有敌手（NS/EW 均引擎）各跑到叫牌结束；
 * 3) 统计错误、fallback、异常，输出 JSON + Markdown 报告。
 */
import fs from 'node:fs';
import path from 'node:path';
import { handView, evaluate } from '@hayato/bridge-constraints';
import { dealConstrained } from '@hayato/bridge-deal';
import { SUITS, type Seat } from '@hayato/bridge-core';
import { BUILTIN_SYSTEMS, loadSystem } from '@hayato/bridge-system';
import { createSession } from '@hayato/bridge-engine';
import {
  PRESET_CATEGORIES, applyConditionPreset, buildDealConditions,
} from '../src/components/practice/deal-condition-model';

const PER_CLASS = Number(process.env.DEAL_CLASS_COUNT ?? 100);
const SEATS: Seat[] = ['N', 'E', 'S', 'W'];

function validateDeal(deal: Record<Seat, Record<string, string[]>>): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const seat of SEATS) {
    let n = 0;
    for (const suit of SUITS) {
      for (const rank of deal[seat]?.[suit] ?? []) {
        n += 1;
        const card = `${suit}${rank}`;
        if (seen.has(card)) errors.push(`重复牌 ${card}`);
        seen.add(card);
      }
    }
    if (n !== 13) errors.push(`${seat} 张数 ${n} ≠ 13`);
  }
  if (seen.size !== 52) errors.push(`总牌数 ${seen.size} ≠ 52`);
  return errors;
}

async function runAuction(system: ReturnType<typeof loadSystem>, deal: any, mode: 'no-opponent' | 'with-opponent') {
  let s = createSession({
    system,
    ...(mode === 'with-opponent' ? { oppSystem: system } : {}),
    deal, dealer: 'N', vulnerability: 'None', userSeat: null,
    mode: mode === 'with-opponent' ? 'selfplay' : 'no-opponent', seed: 'deal-class-bench',
  });
  let guard = 0;
  let error: string | null = null;
  try {
    while (!s.state.ended && guard < 80) { s = s.autoCall(); guard += 1; }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  let fallback = 0;
  for (const d of s.state.decisions) if (d.mode === 'fallback') fallback += 1;
  return {
    ended: s.state.ended,
    error,
    calls: s.state.calls.length,
    decisions: s.state.decisions.length,
    fallback,
    contract: s.state.contract ? `${s.state.contract.level}${s.state.contract.denom}` : 'PASS',
  };
}

interface PresetReport {
  category: string;
  preset: string;
  label: string;
  requested: number;
  generated: number;
  failed: number;
  invalid: number;
  invalidExamples: string[];
  noOpponent: { ended: number; errors: number; fallback: number; calls: number; errorExamples: string[] };
  withOpponent: { ended: number; errors: number; fallback: number; calls: number; errorExamples: string[] };
  avgAttempts: number;
  ms: number;
}

async function main() {
  const system = loadSystem(BUILTIN_SYSTEMS[0]!);
  const reports: PresetReport[] = [];
  const t0 = Date.now();
  for (const category of PRESET_CATEGORIES) {
    for (const preset of category.presets) {
      const c0 = Date.now();
      const state = applyConditionPreset(preset.value);
      const built = buildDealConditions(state);
      const report: PresetReport = {
        category: category.label, preset: preset.value, label: preset.label, requested: PER_CLASS,
        generated: 0, failed: 0, invalid: 0, invalidExamples: [],
        noOpponent: { ended: 0, errors: 0, fallback: 0, calls: 0, errorExamples: [] },
        withOpponent: { ended: 0, errors: 0, fallback: 0, calls: 0, errorExamples: [] },
        avgAttempts: 0, ms: 0,
      };
      let attemptSum = 0;
      for (let i = 0; i < PER_CLASS; i += 1) {
        let attempts = 0;
        try {
          const result = dealConstrained({
            dealer: 'N', vulnerability: 'None', seed: `deal-class-${preset.value}-${i}`,
            seats: built.seats,
            predeal: built.predeal.length > 0 ? built.predeal : undefined,
            maxAttempts: 200000,
          }, { onAttempt: (n) => { attempts = n; } });
          attemptSum += attempts;
          report.generated += 1;
          const errors = validateDeal(result.deal as any);
          for (const seat of SEATS) {
            const c = built.seats[seat];
            if (!c) continue;
            const r = evaluate(c, handView(result.deal[seat], seat));
            if (!r.ok) errors.push(`${seat} 约束不满足：${r.violations[0]?.message ?? 'unknown'}`);
          }
          if (errors.length > 0) {
            report.invalid += 1;
            if (report.invalidExamples.length < 3) report.invalidExamples.push(`${i}: ${errors.slice(0, 2).join('；')}`);
            continue;
          }
          for (const mode of ['no-opponent', 'with-opponent'] as const) {
            const r = await runAuction(system, result.deal, mode);
            const bucket = mode === 'no-opponent' ? report.noOpponent : report.withOpponent;
            if (r.ended) bucket.ended += 1;
            bucket.calls += r.calls;
            bucket.fallback += r.fallback;
            if (r.error) {
              bucket.errors += 1;
              if (bucket.errorExamples.length < 3) bucket.errorExamples.push(`${i}: ${r.error}`);
            }
          }
        } catch (e) {
          report.failed += 1;
          if (report.invalidExamples.length < 3) report.invalidExamples.push(`${i}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      report.avgAttempts = report.generated > 0 ? Math.round(attemptSum / report.generated) : 0;
      report.ms = Date.now() - c0;
      reports.push(report);
      console.log(`${category.label} / ${preset.label}: 生成 ${report.generated}/${PER_CLASS}, 失败 ${report.failed}, 无效 ${report.invalid}, 无对手错误 ${report.noOpponent.errors} fallback ${report.noOpponent.fallback}, 有敌手错误 ${report.withOpponent.errors} fallback ${report.withOpponent.fallback}, avgAttempts ${report.avgAttempts}, ${report.ms}ms`);
    }
  }
  const total = reports.reduce((n, r) => n + r.requested, 0);
  const summary = {
    generatedAt: new Date().toISOString(),
    categories: PRESET_CATEGORIES.length,
    classes: reports.length,
    perClass: PER_CLASS,
    requestedDeals: total,
    generatedDeals: reports.reduce((n, r) => n + r.generated, 0),
    failedDeals: reports.reduce((n, r) => n + r.failed, 0),
    invalidDeals: reports.reduce((n, r) => n + r.invalid, 0),
    noOpponentErrors: reports.reduce((n, r) => n + r.noOpponent.errors, 0),
    withOpponentErrors: reports.reduce((n, r) => n + r.withOpponent.errors, 0),
    noOpponentFallback: reports.reduce((n, r) => n + r.noOpponent.fallback, 0),
    withOpponentFallback: reports.reduce((n, r) => n + r.withOpponent.fallback, 0),
    noOpponentCalls: reports.reduce((n, r) => n + r.noOpponent.calls, 0),
    withOpponentCalls: reports.reduce((n, r) => n + r.withOpponent.calls, 0),
    ms: Date.now() - t0,
  };
  const outJson = path.resolve('docs/designs/D-001-practice-ground/baselines/deal-class-bench.json');
  fs.mkdirSync(path.dirname(outJson), { recursive: true });
  fs.writeFileSync(outJson, `${JSON.stringify({ summary, reports }, null, 2)}\n`);
  console.log('SUMMARY', JSON.stringify(summary));
  const md = [
    '# D-001 · 14 牌型类别基准（每类 100 副）', '',
    `生成时间：${summary.generatedAt}；命令：\`npm run bench:deals\`。`,
    `覆盖 **${summary.categories} 类 / ${summary.classes} 个快捷牌型**，每个牌型 **${summary.perClass} 副**，共请求 ${summary.requestedDeals} 副、生成 ${summary.generatedDeals} 副。`, '',
    '| 类别 | 牌型 | 生成/请求 | 失败 | 无效 | 无对手错误 | 无对手 fallback | 有敌手错误 | 有敌手 fallback | 平均尝试 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...reports.map((r) => `| ${r.category} | ${r.label} (\`${r.preset}\`) | ${r.generated}/${r.requested} | ${r.failed} | ${r.invalid} | ${r.noOpponent.errors} | ${r.noOpponent.fallback} | ${r.withOpponent.errors} | ${r.withOpponent.fallback} | ${r.avgAttempts} |`),
    '',
    `总计：失败 ${summary.failedDeals}，无效 ${summary.invalidDeals}，无对手错误 ${summary.noOpponentErrors}，有敌手错误 ${summary.withOpponentErrors}，无对手 fallback ${summary.noOpponentFallback}/${summary.noOpponentCalls}，有敌手 fallback ${summary.withOpponentFallback}/${summary.withOpponentCalls}，耗时 ${summary.ms}ms。`,
    '', '> 该基准只验证发牌 + 叫牌流程闭环（不做双明手/打牌）；双明手全流程见 `12-flow-eval.md`。',
  ].join('\n');
  fs.writeFileSync(path.resolve('docs/designs/D-001-practice-ground/14-deal-class-bench.md'), `${md}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
