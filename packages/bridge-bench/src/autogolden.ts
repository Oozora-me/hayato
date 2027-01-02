import { dealToPbn, nextSeat, type Call, type Seat } from '@hayato/bridge-core';
import { loadSystem, type LoadedSystem, type SystemDoc } from '@hayato/bridge-system';
import { dealConstrained } from '@hayato/bridge-deal';
import { createSession } from '@hayato/bridge-engine';
import type { GoldenCase } from './golden';

/**
 * 自动黄金生成器（设计 08 §6.2）：
 * 从 state pattern 反推可执行前缀（anchored 且全部 token 为字面量叫品），
 * 用规则 requires 约束发牌，跑引擎到目标步；只有实际命中该规则且 mode=hard 才生成回归样例。
 * 注意：正例只用于“回归”（提醒规则行为漂移），不作为规则语义正确性的唯一证据。
 */
export interface AutoGoldenSkip {
  ruleId: string;
  stateId: string;
  reason: string;
}

export interface AutoGoldenResult {
  systemId: string;
  cases: GoldenCase[];
  skipped: AutoGoldenSkip[];
  stats: {
    candidateRules: number;
    generated: number;
    skipped: number;
    byReason: Record<string, number>;
    coveragePct: number;
  };
}

function anchorPrefix(system: LoadedSystem, stateId: string): Call[] | null {
  const loaded = system.states.find((s) => s.id === stateId);
  if (!loaded) return null;
  for (const cp of loaded.compiled) {
    for (const alt of cp.alternatives) {
      if (!alt.anchored || alt.quantifier) continue;
      if (alt.tokens.length === 0) return [];
      if (alt.tokens.every((t) => t.kind === 'call' && t.call && t.literal !== false)) {
        return alt.tokens.map((t) => t.call!);
      }
    }
  }
  return null;
}

export function generateAutoGolden(
  doc: SystemDoc,
  opts: { maxAttempts?: number; onlyState?: string } = {},
): AutoGoldenResult {
  const system = loadSystem(doc);
  const cases: GoldenCase[] = [];
  const skipped: AutoGoldenSkip[] = [];
  const byReason: Record<string, number> = {};
  let candidateRules = 0;
  const skip = (ruleId: string, stateId: string, reason: string) => {
    skipped.push({ ruleId, stateId, reason });
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  };

  for (const state of doc.trees.flatMap((t) => t.states)) {
    if (opts.onlyState && state.id !== opts.onlyState) continue;
    const prefix = anchorPrefix(system, state.id);
    const seat = nextSeat('N', prefix?.length ?? 0) as Seat;
    const rulesWithRequires = state.rules.filter((r) => r.requires && r.call);
    for (const rule of rulesWithRequires) {
      candidateRules += 1;
      if (!prefix) {
        skip(rule.id, state.id, 'prefix-not-derivable');
        continue;
      }
      if (rule.convention && !system.isConventionEnabled(rule.convention)) {
        skip(rule.id, state.id, 'convention-disabled');
        continue;
      }
      let deal;
      try {
        const res = dealConstrained({
          dealer: 'N', vulnerability: 'None', seed: `auto-golden-${rule.id}`,
          seats: { [seat]: rule.requires! },
          maxAttempts: opts.maxAttempts ?? 20_000,
        });
        deal = res.deal;
      } catch {
        skip(rule.id, state.id, 'unsatisfiable-requires');
        continue;
      }
      try {
        let session = createSession({
          system, deal, dealer: 'N', vulnerability: 'None', userSeat: null, mode: 'selfplay',
          seed: `auto-golden-${rule.id}`,
        });
        for (const call of prefix) session = session.apply(call);
        session = session.autoCall();
        const decision = session.state.decisions[session.state.decisions.length - 1]!;
        if (decision.ruleId !== rule.id) {
          skip(rule.id, state.id, decision.mode === 'hard' ? 'shadowed-by-other-rule' : 'requires-too-wide-or-state-unreached');
          continue;
        }
        if (decision.mode !== 'hard') {
          skip(rule.id, state.id, 'requires-too-wide');
          continue;
        }
        cases.push({
          id: `auto-${rule.id}`,
          source: 'autogolden',
          note: `${state.id} / ${rule.id}`,
          dealer: 'N',
          vulnerability: 'None',
          deal: dealToPbn(deal, 'N'),
          ...(prefix.length > 0 ? { prefix } : {}),
          stopAfter: true,
          expected: [{
            seat,
            call: decision.call,
            ruleId: decision.ruleId,
            alert: Boolean(decision.alert?.required),
            mode: 'hard',
          }],
        });
      } catch (error) {
        skip(rule.id, state.id, `engine-error:${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  const generated = cases.length;
  return {
    systemId: doc.id,
    cases,
    skipped,
    stats: {
      candidateRules,
      generated,
      skipped: skipped.length,
      byReason,
      coveragePct: candidateRules === 0 ? 0 : Math.round((generated / candidateRules) * 1000) / 10,
    },
  };
}
