import type { Call } from '@hayato/bridge-core';
import { bidRank, parseCall } from '@hayato/bridge-core';
import type { CompiledAlt, CompiledPattern } from './types';

const DENOMS = ['NT', 'S', 'H', 'D', 'C'];

function toCall(raw: string): Call | null {
  return parseCall(raw);
}

function parseSimpleToken(token: string): Array<{ kind: 'call' | 'any'; call?: Call; literal?: boolean }> | null {
  if (token === '*') return [{ kind: 'any' }];
  const call = toCall(token);
  if (call) return [{ kind: 'call', call }];
  return null;
}

/** 解析 token 的可选展开（处理 (1H|1S)、1(H|S)、(2C) 注释） */
function expandToken(raw: string): { alts: Array<Array<{ kind: 'call' | 'any'; call?: Call; literal?: boolean }>>; quantifier?: CompiledAlt['quantifier'] } | null {
  const token = raw.trim();
  if (!token) return null;
  // 量词：bid<2H / bid>=1S
  const q = /^bid(<=|>=|<|>)(.+)$/i.exec(token);
  if (q) {
    const bid = toCall(q[2]!);
    if (!bid || bidRank(bid) === null) return null;
    return { alts: [[]], quantifier: { op: q[1] as '<' | '<=' | '>' | '>=', bid } };
  }
  // 同阶花色展开：1(H|S)
  const lvl = /^([1-7])\(([^()]+)\)$/.exec(token);
  if (lvl) {
    const parts = lvl[2]!.split('|').map((p) => p.trim().toUpperCase());
    const calls: Call[] = [];
    for (const p of parts) {
      const denom = p === 'N' ? 'NT' : p;
      if (!DENOMS.includes(denom)) return null;
      calls.push(`${lvl[1]}${denom}` as Call);
    }
    return { alts: calls.map((c) => [{ kind: 'call' as const, call: c, literal: false }]) };
  }
  // 完整叫品二选多：(1H|1S)
  if (token.startsWith('(') && token.endsWith(')')) {
    const inner = token.slice(1, -1);
    if (inner.includes('|')) {
      const parts = inner.split('|').map((p) => p.trim());
      const calls: Call[] = [];
      for (const p of parts) {
        const c = toCall(p);
        if (!c) return null;
        calls.push(c);
      }
      return { alts: calls.map((c) => [{ kind: 'call' as const, call: c, literal: false }]) };
    }
    // 单叫品括号：注释（忽略括号）
    const single = parseSimpleToken(inner);
    return single ? { alts: [single] } : null;
  }
  const simple = parseSimpleToken(token);
  return simple ? { alts: [simple] } : null;
}

function splitTokens(source: string): string[] | null {
  const normalized = source.trim().replace(/-/g, ' ').replace(/\s+/g, ' ');
  if (!normalized) return null;
  // 括号内不拆
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  for (const ch of normalized) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth < 0) return null;
    if (ch === ' ' && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (depth !== 0) return null;
  if (cur) out.push(cur);
  return out;
}

/**
 * 编译叫牌模式（L04 §3）：
 * - token: 具体叫品 / * / ...（仅开头）/ ?（仅结尾）/ bid 量词（仅 ? 前）/ alt 展开
 * - 逗号拆成多个 pattern 字符串时可分别编译（调用方使用 compilePatterns）
 */
export function compilePattern(source: string): CompiledPattern | null {
  const rawTokens = splitTokens(source);
  if (!rawTokens || rawTokens.length === 0) return null;
  if (rawTokens[rawTokens.length - 1] !== '?') return null;
  const body = rawTokens.slice(0, -1);
  let anchored = true;
  let rest = body;
  if (rest[0] === '...') {
    anchored = false;
    rest = rest.slice(1);
  }
  if (rest.includes('...')) return null;
  if (rest.includes('?')) return null;

  // 逐 token 展开（笛卡尔积，上限 64）
  let combos: Array<{ tokens: Array<{ kind: 'call' | 'any'; call?: Call; literal?: boolean }>; literalCount: number; quantifier?: CompiledAlt['quantifier'] }> = [
    { tokens: [], literalCount: 0 },
  ];
  for (let i = 0; i < rest.length; i += 1) {
    const tok = rest[i]!;
    const expanded = expandToken(tok);
    if (!expanded) return null;
    if (expanded.quantifier) {
      // 量词只能单独作为最后一个 token（且不能与其它 token 组合）
      if (rest.length !== 1) return null;
      return {
        source,
        alternatives: [{ tokens: [], anchored, literalCount: 0, quantifier: expanded.quantifier }],
      };
    }
    const next: typeof combos = [];
    for (const base of combos) {
      for (const alt of expanded.alts) {
        const tokens = [...base.tokens, ...alt];
        const literalCount = base.literalCount + alt.filter((t) => t.kind === 'call' && t.literal !== false).length;
        next.push({ tokens, literalCount });
        if (next.length > 64) return null;
      }
    }
    combos = next;
  }
  if (combos.length > 64) return null;
  return {
    source,
    alternatives: combos.map((c) => ({ tokens: c.tokens, anchored, literalCount: c.literalCount })),
  };
}

/** 剥离前导 Pass */
export function matchKeyOf(auction: readonly Call[]): Call[] {
  let i = 0;
  while (i < auction.length && auction[i] === 'P') i += 1;
  return auction.slice(i);
}

function lastBidOf(auction: readonly Call[]): Call | null {
  for (let i = auction.length - 1; i >= 0; i -= 1) {
    const c = auction[i]!;
    if (c !== 'P' && c !== 'X' && c !== 'XX') return c;
  }
  return null;
}

export function altMatches(alt: CompiledAlt, matchKey: readonly Call[], auction: readonly Call[]): boolean {
  if (alt.quantifier) {
    const last = lastBidOf(auction);
    if (!last) return false;
    const lr = bidRank(last);
    const qr = bidRank(alt.quantifier.bid);
    if (lr === null || qr === null) return false;
    switch (alt.quantifier.op) {
      case '<': return lr < qr;
      case '<=': return lr <= qr;
      case '>': return lr > qr;
      case '>=': return lr >= qr;
    }
  }
  const tokens = alt.tokens;
  if (alt.anchored && matchKey.length !== tokens.length) return false;
  if (!alt.anchored && matchKey.length < tokens.length) return false;
  const offset = matchKey.length - tokens.length;
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]!;
    const key = matchKey[offset + i]!;
    if (t.kind === 'any') continue;
    if (t.call !== key) return false;
  }
  return true;
}

/** 匹配并返回最佳特异性（未命中返回 null） */
export function matchSpecificity(cp: CompiledPattern, matchKey: readonly Call[], auction: readonly Call[] = matchKey): number | null {
  let best: number | null = null;
  for (const alt of cp.alternatives) {
    if (!altMatches(alt, matchKey, auction)) continue;
    const spec = (alt.anchored ? 1000 : 0) + alt.literalCount * 10 + alt.tokens.length;
    if (best === null || spec > best) best = spec;
  }
  return best;
}

export function matchCompiled(cp: CompiledPattern, matchKey: readonly Call[], auction: readonly Call[] = matchKey): boolean {
  return matchSpecificity(cp, matchKey, auction) !== null;
}

/** 用于重复检测的规范化签名（排序后的 alt 描述） */
export function patternSignature(cp: CompiledPattern): string {
  const parts = cp.alternatives.map((alt) => {
    if (alt.quantifier) return `q:${alt.quantifier.op}${alt.quantifier.bid}`;
    const body = alt.tokens.map((t) => (t.kind === 'any' ? '*' : t.call)).join(',');
    return `${alt.anchored ? 'A' : 'S'}:${body}`;
  });
  parts.sort();
  return parts.join('|');
}
