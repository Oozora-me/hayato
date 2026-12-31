import type { Constraint } from './types';

export interface ShapeMatcher {
  source: string;
  groups: ShapeGroup[];
  /** 所有 token 数（必须为 4） */
  tokenCount: number;
}

export interface ShapeGroup {
  /** 需要匹配到“接下来 len 个花色”的长度要求；ordered=true 时按顺序，false 时可任意排列 */
  ordered: boolean;
  tokens: Array<number | 'x'>;
}

export class ShapeParseError extends Error {
  code: 'INVALID_SHAPE';
  constructor(message: string) {
    super(message);
    this.name = 'ShapeParseError';
    this.code = 'INVALID_SHAPE';
  }
}

/** 解析 Shape 模式（S,H,D,C 固定顺序；括号组内可任意排列；x 为 0..13 通配）；非法抛 ShapeParseError */
export function parseShape(pattern: string): ShapeMatcher {
  const src = pattern.trim().toLowerCase().replace(/\s+/g, '');
  if (!src) throw new ShapeParseError('shape 模式为空');
  const groups: ShapeGroup[] = [];
  let i = 0;
  let tokenCount = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '(') {
      const end = src.indexOf(')', i + 1);
      if (end < 0) throw new ShapeParseError(`shape 括号未闭合：${pattern}`);
      const inner = src.slice(i + 1, end);
      if (!inner) throw new ShapeParseError('shape 空括号');
      const tokens: Array<number | 'x'> = [];
      for (const c of inner) tokens.push(parseToken(c, pattern));
      groups.push({ ordered: false, tokens });
      tokenCount += tokens.length;
      i = end + 1;
    } else if (ch === ')' || ch === '*') {
      if (ch === '*') {
        groups.push({ ordered: true, tokens: ['x'] });
        tokenCount += 1;
        i += 1;
      } else {
        throw new ShapeParseError(`shape 多余的右括号：${pattern}`);
      }
    } else if (ch === 'x') {
      groups.push({ ordered: true, tokens: ['x'] });
      tokenCount += 1;
      i += 1;
    } else if (ch >= '0' && ch <= '9') {
      groups.push({ ordered: true, tokens: [Number(ch)] });
      tokenCount += 1;
      i += 1;
    } else {
      throw new ShapeParseError(`shape 非法字符：${ch}`);
    }
  }
  if (tokenCount !== 4) throw new ShapeParseError(`shape 必须恰好 4 个长度（实际 ${tokenCount}）：${pattern}`);
  return { source: pattern, groups, tokenCount };
}

function parseToken(c: string, pattern: string): number | 'x' {
  if (c === 'x' || c === '*') return 'x';
  if (c >= '0' && c <= '9') return Number(c);
  throw new ShapeParseError(`shape 非法 token：${c}（${pattern}）`);
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const out: T[][] = [];
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const p of permutations(rest)) {
      const candidate = [items[i]!, ...p];
      const key = candidate.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(candidate);
    }
  }
  return out;
}

interface ShapeMatchResult {
  ok: boolean;
  /** 匹配成功时的具体长度分配（S,H,D,C 被模式接受的目标长度，x 记为手牌实际值） */
  targets?: [number, number, number, number];
  /** 失配时的最小 L1 距离（用于软拟合） */
  distance?: number;
  distanceTarget?: [number, number, number, number];
}

function matchRec(groups: ShapeGroup[], gi: number, suitIdx: number, lengths: readonly [number, number, number, number], assigned: number[]): ShapeMatchResult {
  if (gi >= groups.length) return { ok: true, targets: assigned as [number, number, number, number] };
  const group = groups[gi];
  const size = group.tokens.length;
  if (suitIdx + size > 4) return { ok: false };
  const orders = group.ordered ? [group.tokens] : permutations(group.tokens);
  for (const tokens of orders) {
    let fits = true;
    for (let k = 0; k < size; k += 1) {
      const t = tokens[k]!;
      if (t !== 'x' && lengths[suitIdx + k] !== t) {
        fits = false;
        break;
      }
    }
    if (!fits) continue;
    const nextAssigned = [...assigned, ...lengths.slice(suitIdx, suitIdx + size)];
    const r = matchRec(groups, gi + 1, suitIdx + size, lengths, nextAssigned);
    if (r.ok) return r;
  }
  return { ok: false };
}

export function matchShape(pattern: string | ShapeMatcher, lengths: readonly [number, number, number, number]): boolean {
  const matcher = typeof pattern === 'string' ? parseShape(pattern) : pattern;
  return matchRec(matcher.groups, 0, 0, lengths, []).ok;
}

/**
 * 软拟合用：返回模式与手牌长度的最小 L1 距离；完全匹配为 0。
 * 对括号组内 token 的排列与跨组的花色分配做穷举（token 总数固定 4，开销常数级）。
 */
export function shapeDistance(pattern: string | ShapeMatcher, lengths: readonly [number, number, number, number]): number {
  const matcher = typeof pattern === 'string' ? parseShape(pattern) : pattern;
  let best = Infinity;
  const walk = (gi: number, suitIdx: number, cost: number) => {
    if (cost >= best) return;
    if (gi >= matcher.groups.length) {
      if (suitIdx === 4) best = Math.min(best, cost);
      return;
    }
    const group = matcher.groups[gi];
    const size = group.tokens.length;
    if (suitIdx + size > 4) return;
    const orders = group.ordered ? [group.tokens] : permutations(group.tokens);
    for (const tokens of orders) {
      let add = 0;
      for (let k = 0; k < size; k += 1) {
        const t = tokens[k]!;
        if (t === 'x') continue;
        add += Math.abs(lengths[suitIdx + k]! - t);
      }
      walk(gi + 1, suitIdx + size, cost + add);
    }
  };
  walk(0, 0, 0);
  return best;
}

/** 内置常用约束工厂（供体系 YAML/测试使用） */
export const C = {
  true: (): Constraint => ({ kind: 'true' }),
  false: (): Constraint => ({ kind: 'false' }),
  hcp: (min?: number, max?: number): Constraint => ({ kind: 'hcp', min, max }),
  len: (suit: 'S' | 'H' | 'D' | 'C', min?: number, max?: number): Constraint => ({ kind: 'suitLength', suit, min, max }),
  shape: (pattern: string): Constraint => ({ kind: 'shape', pattern }),
  holds: (cards: string[], all = true): Constraint => ({ kind: 'holds', cards: cards as never, all }),
  and: (...of: Constraint[]): Constraint => ({ kind: 'and', of }),
  or: (...of: Constraint[]): Constraint => ({ kind: 'or', of }),
  not: (of: Constraint): Constraint => ({ kind: 'not', of }),
};

