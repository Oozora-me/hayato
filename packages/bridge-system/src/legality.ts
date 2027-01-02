import { parseBid } from '@hayato/bridge-core';
import type { Call, SysState, SystemDoc } from './types';
import { compilePattern } from './pattern';

export interface IllegalRuleCall {
  stateId: string;
  ruleId: string;
  call: Call;
  branchHighest: Call;
  reason: string;
}

function isBidCall(call: Call): boolean {
  return parseBid(call) !== null;
}

function isBidToken(call: Call | undefined): call is Call {
  return Boolean(call && isBidCall(call));
}

function bidRankOf(call: Call): number | null {
  const bid = parseBid(call);
  if (!bid) return null;
  const denomOrder = ['C', 'D', 'H', 'S', 'NT'];
  return (bid.level - 1) * 5 + denomOrder.indexOf(bid.denom);
}

/**
 * 静态规则合法性（形式化 L0，11 §2）：
 * 对每个状态 pattern 的每个「可判定」分支（无 `*` 通配、非量词），取显式叫品中的最高 bid；
 * 若规则静态叫品是 bid 且不高于该最高叫，则必产生非法叫品。
 * 无法证明的分支（含通配/量词）保守跳过，避免误报。
 */
export function findIllegalStaticRuleCalls(doc: Pick<SystemDoc, 'trees' | 'sharedTrees'>): IllegalRuleCall[] {
  const out: IllegalRuleCall[] = [];
  const states: SysState[] = [
    ...(doc.trees ?? []).flatMap((t) => t.states ?? []),
    ...Object.values(doc.sharedTrees ?? {}).flatMap((t) => t.states ?? []),
  ];
  for (const state of states) {
    const compiled = compilePattern(state.pattern);
    if (!compiled) continue;
    for (const rule of state.rules) {
      if (!rule.call || !isBidCall(rule.call)) continue;
      const ruleRank = bidRankOf(rule.call);
      if (ruleRank === null) continue;
      // 规则 when 若限定 partner_last_call，则只需考虑对应分支（token[L-2] 是同伴最后一叫）
      const partnerGuard = rule.when?.partner_last_call;
      const allowedPartner = partnerGuard === undefined
        ? null
        : new Set<string>(Array.isArray(partnerGuard) ? partnerGuard : [partnerGuard]);
      let offending: { call: Call; rank: number } | null = null;
      for (const alt of compiled.alternatives) {
        if (alt.quantifier) continue;
        if (alt.tokens.some((t) => t.kind === 'any')) continue;
        if (allowedPartner) {
          const partnerToken = alt.tokens.length >= 2 ? alt.tokens[alt.tokens.length - 2] : undefined;
          if (!partnerToken || partnerToken.kind !== 'call' || !partnerToken.call) continue;
          if (!allowedPartner.has(partnerToken.call)) continue;
        }
        let highest: { call: Call; rank: number } | null = null;
        for (const t of alt.tokens) {
          if (t.kind !== 'call' || !isBidToken(t.call)) continue;
          const rank = bidRankOf(t.call);
          if (rank === null) continue;
          if (!highest || rank > highest.rank) highest = { call: t.call, rank };
        }
        if (highest && ruleRank <= highest.rank) {
          offending = highest;
          break;
        }
      }
      if (offending) {
        out.push({
          stateId: state.id,
          ruleId: rule.id,
          call: rule.call,
          branchHighest: offending.call,
          reason: `规则 ${rule.id} 叫 ${rule.call}，不高于状态 ${state.id} 分支最高叫 ${offending.call}（必非法）`,
        });
      }
    }
  }
  return out;
}
