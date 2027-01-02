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
    } else if ('tTjJqQkK'.includes(ch)) {
      groups.push({ ordered: true, tokens: [parseToken(ch, pattern)] });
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
  // Redeal 兼容：T/J/Q/K 表示 10/11/12/13 张
  const upper = c.toUpperCase();
  if (upper === 'T') return 10;
  if (upper === 'J') return 11;
  if (upper === 'Q') return 12;
  if (upper === 'K') return 13;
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

const compiled = new Map<string, ShapeMatcher | Shape>();
export function compileShape(pattern: string): ShapeMatcher | Shape {
  const hit = compiled.get(pattern);
  if (hit) return hit;
  const result = isShapeAlgebra(pattern) ? Shape.from(pattern) : parseShape(pattern);
  if (compiled.size >= 256) compiled.delete(compiled.keys().next().value!);
  compiled.set(pattern, result);
  return result;
}

export function matchShape(pattern: string | ShapeMatcher | Shape, lengths: readonly [number, number, number, number]): boolean {
  if (pattern instanceof Shape) return pattern.contains(lengths);
  if (typeof pattern === 'string') return matchShape(compileShape(pattern), lengths);
  return matchRec(pattern.groups, 0, 0, lengths, []).ok;
}

/**
 * 软拟合用：返回模式与手牌长度的最小 L1 距离；完全匹配为 0。
 * 对括号组内 token 的排列与跨组的花色分配做穷举（token 总数固定 4，开销常数级）。
 */
export function shapeDistance(pattern: string | ShapeMatcher | Shape, lengths: readonly [number, number, number, number]): number {
  if (pattern instanceof Shape) return pattern.distance(lengths);
  if (typeof pattern === 'string') return shapeDistance(compileShape(pattern), lengths);
  const matcher = pattern;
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
  balanced: (): Constraint => ({ kind: 'shape', pattern: 'balanced' }),
  semibalanced: (): Constraint => ({ kind: 'shape', pattern: 'semibalanced' }),
  holds: (cards: string[], all = true): Constraint => ({ kind: 'holds', cards: cards as never, all }),
  and: (...of: Constraint[]): Constraint => ({ kind: 'and', of }),
  or: (...of: Constraint[]): Constraint => ({ kind: 'or', of }),
  not: (of: Constraint): Constraint => ({ kind: 'not', of }),
};

type Lengths = readonly [number, number, number, number];

const ALL_SHAPES: Array<[number, number, number, number]> = [];
for (let s = 0; s <= 13; s += 1) {
  for (let h = 0; h <= 13 - s; h += 1) {
    for (let d = 0; d <= 13 - s - h; d += 1) {
      ALL_SHAPES.push([s, h, d, 13 - s - h - d]);
    }
  }
}

function shapeKey(lengths: Lengths): string {
  return `${lengths[0]},${lengths[1]},${lengths[2]},${lengths[3]}`;
}

function isShapeAlgebra(pattern: string): boolean {
  const src = pattern.trim().toLowerCase().replace(/\s+/g, '');
  if (src === 'balanced' || src === 'semibalanced') return true;
  let depth = 0;
  for (const ch of src) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if ((ch === '+' || ch === '-') && depth === 0) return true;
  }
  return false;
}

function splitAlgebra(pattern: string): Array<{ op: '+' | '-' | null; term: string }> {
  const src = pattern.trim().toLowerCase().replace(/\s+/g, '');
  const out: Array<{ op: '+' | '-' | null; term: string }> = [];
  let depth = 0;
  let buf = '';
  let op: '+' | '-' | null = null;
  for (const ch of src) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if ((ch === '+' || ch === '-') && depth === 0) {
      if (!buf) throw new ShapeParseError(`shape 代数表达式缺项：${pattern}`);
      out.push({ op, term: buf });
      op = ch;
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (!buf) throw new ShapeParseError(`shape 代数表达式缺项：${pattern}`);
  out.push({ op, term: buf });
  return out;
}

/** Redeal 风格 Shape 集合：单模式、并集、差集，以及 balanced / semibalanced 预置。 */
export class Shape {
  readonly source: string;
  private readonly table: Set<string>;
  readonly minLs: [number, number, number, number];
  readonly maxLs: [number, number, number, number];

  private constructor(source: string, table: Set<string>) {
    this.source = source;
    this.table = table;
    const minLs: [number, number, number, number] = [13, 13, 13, 13];
    const maxLs: [number, number, number, number] = [0, 0, 0, 0];
    for (const key of table) {
      const parts = key.split(',').map(Number) as [number, number, number, number];
      for (let i = 0; i < 4; i += 1) {
        minLs[i] = Math.min(minLs[i]!, parts[i]!);
        maxLs[i] = Math.max(maxLs[i]!, parts[i]!);
      }
    }
    this.minLs = minLs;
    this.maxLs = maxLs;
  }

  static from(pattern: string): Shape {
    const src = pattern.trim();
    if (!src) throw new ShapeParseError('shape 模式为空');
    const compact = src.toLowerCase().replace(/\s+/g, '');
    if (compact === 'balanced') return BALANCED;
    if (compact === 'semibalanced') return SEMIBALANCED;
    if (isShapeAlgebra(compact)) {
      const terms = splitAlgebra(compact);
      let acc = Shape.fromAtom(terms[0]!.term);
      for (let i = 1; i < terms.length; i += 1) {
        const next = Shape.fromAtom(terms[i]!.term);
        acc = terms[i]!.op === '-' ? acc.sub(next) : acc.add(next);
      }
      return new Shape(pattern, acc.table);
    }
    return Shape.fromAtom(compact, pattern);
  }

  private static fromAtom(compact: string, source = compact): Shape {
    if (compact === 'balanced') return BALANCED;
    if (compact === 'semibalanced') return SEMIBALANCED;
    const matcher = parseShape(compact);
    const table = new Set<string>();
    for (const lengths of ALL_SHAPES) {
      if (matchRec(matcher.groups, 0, 0, lengths, []).ok) table.add(shapeKey(lengths));
    }
    return new Shape(source, table);
  }

  add(other: Shape): Shape {
    const table = new Set(this.table);
    for (const key of other.table) table.add(key);
    return new Shape(`${this.source}+${other.source}`, table);
  }

  sub(other: Shape): Shape {
    const table = new Set<string>();
    for (const key of this.table) {
      if (!other.table.has(key)) table.add(key);
    }
    return new Shape(`${this.source}-${other.source}`, table);
  }

  contains(lengths: Lengths): boolean {
    return this.table.has(shapeKey(lengths));
  }

  distance(lengths: Lengths): number {
    if (this.contains(lengths)) return 0;
    let best = Infinity;
    for (const key of this.table) {
      const parts = key.split(',').map(Number);
      const dist = Math.abs(lengths[0] - parts[0]!) + Math.abs(lengths[1] - parts[1]!)
        + Math.abs(lengths[2] - parts[2]!) + Math.abs(lengths[3] - parts[3]!);
      if (dist < best) best = dist;
    }
    return best;
  }

  members(): Array<[number, number, number, number]> {
    return [...this.table].map((key) => key.split(',').map(Number) as [number, number, number, number]);
  }
}

export const BALANCED = Shape.from('(4333)').add(Shape.from('(4432)')).add(Shape.from('(5332)'));
export const SEMIBALANCED = BALANCED.add(Shape.from('(5422)')).add(Shape.from('(6322)'));

