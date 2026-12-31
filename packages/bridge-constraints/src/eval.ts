import type { Card, Suit } from '@hayato/bridge-core';
import type { Constraint, SeatRef } from './types';
import { ConstraintError } from './types';
import type { HandView } from './hand-view';
import type { EvaluatorRegistry } from './registry';
import { createRegistry } from './registry';
import { matchShape, parseShape, shapeDistance } from './shape';

export interface Violation {
  path: string;
  kind: string;
  message: string;
  distance?: number;
}

export interface EvalResult {
  ok: boolean;
  violations: Violation[];
}

export interface SoftScore {
  score: number;
  worst: Violation | null;
}

export interface SoftWeights {
  hcpPerPoint: number;
  lengthPerCard: number;
  shapePerCard: number;
  missingCard: number;
  notInnerHit: number;
  notSharpStart: number;
  notSharpEnd: number;
  countSharpSigma: number;
  evalPerUnit: number;
}

export const DEFAULT_SOFT_WEIGHTS: SoftWeights = {
  hcpPerPoint: 0.8,
  lengthPerCard: 0.35,
  shapePerCard: 0.35,
  missingCard: 1.0,
  notInnerHit: 0.1,
  notSharpStart: 0.5,
  notSharpEnd: 0.9,
  countSharpSigma: 0.6,
  evalPerUnit: 1.0,
};

export interface EvalContext {
  refs?: Record<string, Constraint>;
  registry?: EvaluatorRegistry;
  weights?: Partial<SoftWeights>;
  seatViews?: Partial<Record<SeatRef, HandView>>;
}

const DEFAULT_REGISTRY: EvaluatorRegistry = createRegistry();

function registryOf(ctx?: EvalContext): EvaluatorRegistry {
  return ctx?.registry ?? DEFAULT_REGISTRY;
}
function weightsOf(ctx?: EvalContext): SoftWeights {
  return { ...DEFAULT_SOFT_WEIGHTS, ...(ctx?.weights ?? {}) };
}

function fmtRange(min: number | undefined, max: number | undefined, unit: string): string {
  if (min !== undefined && max !== undefined) return `${min}-${max}${unit}`;
  if (min !== undefined) return `${min}${unit}以上`;
  if (max !== undefined) return `${max}${unit}以下`;
  return `任意${unit}`;
}

function resolveRef(c: { name: string }, ctx: EvalContext | undefined, stack: string[], path: string): Constraint {
  const refs = ctx?.refs;
  if (!refs || !(c.name in refs)) throw new ConstraintError('UNKNOWN_REF', `未定义的约束引用：${c.name}`, path);
  if (stack.includes(c.name)) throw new ConstraintError('REF_CYCLE', `约束引用成环：${[...stack, c.name].join(' → ')}`, path);
  return refs[c.name]!;
}

function seatViewOf(seat: SeatRef, ctx: EvalContext | undefined): HandView {
  const view = ctx?.seatViews?.[seat];
  if (!view) throw new ConstraintError('SEAT_UNAVAILABLE', `缺少座位 ${seat} 的手牌视图`, 'seat');
  return view;
}

interface EvalState {
  ctx?: EvalContext;
  stack: string[];
  depth: number;
  collect: boolean;
}

function evalRec(c: Constraint, hand: HandView, path: string, state: EvalState, violations: Violation[]): boolean {
  if (state.depth > 16) throw new ConstraintError('DEPTH_EXCEEDED', '约束嵌套超过 16 层', path);
  const next = (): EvalState => ({ ...state, depth: state.depth + 1 });
  switch (c.kind) {
    case 'true':
      return true;
    case 'false':
      if (state.collect) violations.push({ path, kind: 'false', message: '恒假约束' });
      return false;
    case 'and': {
      let ok = true;
      c.of.forEach((child, i) => {
        const pass = evalRec(child, hand, `${path}.and[${i}]`, next(), violations);
        if (!pass) ok = false;
      });
      return ok;
    }
    case 'or': {
      for (let i = 0; i < c.of.length; i += 1) {
        const local: Violation[] = [];
        if (evalRec(c.of[i]!, hand, `${path}.or[${i}]`, next(), state.collect ? local : violations)) return true;
        if (state.collect && local[0]) violations.push(local[0]);
      }
      return false;
    }
    case 'not': {
      const local: Violation[] = [];
      const innerOk = evalRec(c.of, hand, `${path}.not`, next(), local);
      if (!innerOk) return true;
      if (state.collect) violations.push({ path, kind: 'not', message: `不满足否定约束：${describe(c.of, state.ctx)}` });
      return false;
    }
    case 'hcp': {
      const v = hand.hcp();
      const ok = (c.min ?? 0) <= v && v <= (c.max ?? 37);
      if (ok) return true;
      const distance = Math.max(0, (c.min ?? 0) - v, v - (c.max ?? 37));
      if (state.collect) violations.push({ path, kind: 'hcp', message: `HCP ${v} 不满足 ${fmtRange(c.min, c.max, ' 点')}`, distance });
      return false;
    }
    case 'suitLength': {
      const v = hand.length(c.suit);
      const ok = (c.min ?? 0) <= v && v <= (c.max ?? 13);
      if (ok) return true;
      const distance = Math.max(0, (c.min ?? 0) - v, v - (c.max ?? 13));
      if (state.collect) violations.push({ path, kind: 'suitLength', message: `${suitName(c.suit)} ${v} 张不满足 ${fmtRange(c.min, c.max, ' 张')}`, distance });
      return false;
    }
    case 'shape': {
      let matcher;
      try {
        matcher = parseShape(c.pattern);
      } catch (error) {
        throw new ConstraintError('INVALID_SHAPE', error instanceof Error ? error.message : String(error), path);
      }
      const ok = matchShape(matcher, hand.lengths());
      if (ok) return true;
      if (state.collect) {
        const d = shapeDistance(matcher, hand.lengths());
        violations.push({ path, kind: 'shape', message: `牌型 ${hand.shapeSorted().join('-')} 不满足 ${c.pattern}`, distance: d });
      }
      return false;
    }
    case 'holds': {
      const all = c.all !== false;
      const present = c.cards.filter((card) => hand.has(card));
      const ok = all ? present.length === c.cards.length : present.length > 0;
      if (ok) return true;
      if (state.collect) {
        const missing = all ? c.cards.filter((card) => !hand.has(card)) : c.cards;
        violations.push({
          path,
          kind: 'holds',
          message: all ? `缺少牌张：${missing.join(' ')}` : `不持有 ${c.cards.join(' ')} 中任何一张`,
          distance: Math.max(1, c.cards.length),
        });
      }
      return false;
    }
    case 'eval': {
      const registry = registryOf(state.ctx);
      const def = registry.get(c.name);
      if (!def) throw new ConstraintError('UNKNOWN_EVALUATOR', `未注册的 evaluator：${c.name}`, path);
      const v = def.evaluate(hand, c.args);
      const ok = (c.min ?? -Infinity) <= v && v <= (c.max ?? Infinity);
      if (ok) return true;
      const distance = Math.max(0, (c.min ?? -Infinity) - v, v - (c.max ?? Infinity));
      if (state.collect) violations.push({ path, kind: 'eval', message: `${c.name}=${v} 不满足 ${fmtRange(c.min, c.max, '')}`, distance });
      return false;
    }
    case 'ref': {
      const target = resolveRef(c, state.ctx, state.stack, path);
      return evalRec(target, hand, `${path}.ref(${c.name})`, { ...next(), stack: [...state.stack, c.name] }, violations);
    }
    case 'seat': {
      const view = seatViewOf(c.seat, state.ctx);
      return evalRec(c.of, view, `${path}.seat(${c.seat})`, next(), violations);
    }
    default:
      throw new ConstraintError('INVALID_CONSTRAINT', `未知约束类型：${(c as { kind: string }).kind}`, path);
  }
}

/** 硬求值（不短路地收集 violations，便于诊断与软分） */
export function evaluate(c: Constraint, hand: HandView, ctx?: EvalContext): EvalResult {
  const violations: Violation[] = [];
  const ok = evalRec(c, hand, 'constraint', { ctx, stack: [], depth: 0, collect: true }, violations);
  return { ok, violations };
}

/** 硬匹配快捷方式（仍完整求值以保持校验异常一致；热路径可用） */
export function matches(c: Constraint, hand: HandView, ctx?: EvalContext): boolean {
  return evaluate(c, hand, ctx).ok;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

interface SoftInternal {
  score: number;
  worst: Violation | null;
}

function worstOf(v: Violation | null, score: number): Violation | null {
  return v;
}

function betterWorst(a: Violation | null, aScore: number, b: Violation | null, bScore: number): Violation | null {
  const pa = a ? 1 - aScore : 0;
  const pb = b ? 1 - bScore : 0;
  return pb > pa ? b : a;
}

function softRec(c: Constraint, hand: HandView, path: string, ctx: EvalContext | undefined, w: SoftWeights, stack: string[], depth: number): SoftInternal {
  if (depth > 16) throw new ConstraintError('DEPTH_EXCEEDED', '约束嵌套超过 16 层', path);
  switch (c.kind) {
    case 'true':
      return { score: 1, worst: null };
    case 'false':
      return { score: 0, worst: { path, kind: 'false', message: '恒假约束' } };
    case 'and': {
      let score = 1;
      let worst: Violation | null = null;
      c.of.forEach((child, i) => {
        const r = softRec(child, hand, `${path}.and[${i}]`, ctx, w, stack, depth + 1);
        worst = betterWorst(worst, score, r.worst, r.score);
        score *= r.score;
      });
      return { score: clamp01(score), worst };
    }
    case 'or': {
      let best: SoftInternal = { score: -1, worst: null };
      c.of.forEach((child, i) => {
        const r = softRec(child, hand, `${path}.or[${i}]`, ctx, w, stack, depth + 1);
        if (r.score > best.score) best = r;
      });
      if (c.of.length === 0) return { score: 0, worst: { path, kind: 'or', message: '空析取' } };
      return { score: clamp01(best.score), worst: best.worst };
    }
    case 'not': {
      const inner = softRec(c.of, hand, `${path}.not`, ctx, w, stack, depth + 1);
      const s = inner.score;
      if (s <= w.notSharpStart) return { score: 1, worst: null };
      if (s >= w.notSharpEnd) return { score: w.notInnerHit, worst: { path, kind: 'not', message: '命中了被否认的条件' } };
      const sharp = 1 - ((s - w.notSharpStart) / (w.notSharpEnd - w.notSharpStart)) * (1 - w.notInnerHit);
      return { score: clamp01(sharp), worst: inner.worst };
    }
    case 'hcp': {
      const v = hand.hcp();
      const dist = Math.max(0, (c.min ?? 0) - v, v - (c.max ?? 37));
      const score = clamp01(1 - dist * w.hcpPerPoint);
      return { score, worst: score >= 1 ? null : { path, kind: 'hcp', message: `HCP ${v}`, distance: dist } };
    }
    case 'suitLength': {
      const v = hand.length(c.suit);
      const dist = Math.max(0, (c.min ?? 0) - v, v - (c.max ?? 13));
      if (dist === 0) return { score: 1, worst: null };
      const score = c.sharp ? Math.exp(-0.5 * (dist / w.countSharpSigma) ** 2) : clamp01(1 - dist * w.lengthPerCard);
      return { score, worst: { path, kind: 'suitLength', message: `${suitName(c.suit)} ${v} 张`, distance: dist } };
    }
    case 'shape': {
      let matcher;
      try {
        matcher = parseShape(c.pattern);
      } catch (error) {
        throw new ConstraintError('INVALID_SHAPE', error instanceof Error ? error.message : String(error), path);
      }
      const dist = shapeDistance(matcher, hand.lengths());
      const score = clamp01(1 - dist * w.shapePerCard);
      return { score, worst: score >= 1 ? null : { path, kind: 'shape', message: `牌型 ${hand.shapeSorted().join('-')}`, distance: dist } };
    }
    case 'holds': {
      const all = c.all !== false;
      if (all) {
        const missing = c.cards.filter((card) => !hand.has(card)).length;
        const score = clamp01(1 - missing * w.missingCard);
        return { score, worst: missing === 0 ? null : { path, kind: 'holds', message: `缺少 ${missing} 张牌`, distance: missing } };
      }
      const anyPresent = c.cards.some((card) => hand.has(card));
      return anyPresent
        ? { score: 1, worst: null }
        : { score: clamp01(1 - c.cards.length * w.missingCard), worst: { path, kind: 'holds', message: '一张都不持有', distance: c.cards.length } };
    }
    case 'eval': {
      const def = registryOf(ctx).get(c.name);
      if (!def) throw new ConstraintError('UNKNOWN_EVALUATOR', `未注册的 evaluator：${c.name}`, path);
      const v = def.evaluate(hand, c.args);
      const dist = Math.max(0, (c.min ?? -Infinity) - v, v - (c.max ?? Infinity));
      if (dist === 0) return { score: 1, worst: null };
      let score: number;
      if (def.soft) score = clamp01(def.soft(hand, { min: c.min, max: c.max }, c.args));
      else score = clamp01(1 - (dist / (def.unit ?? 1)) * w.evalPerUnit);
      return { score, worst: { path, kind: 'eval', message: `${c.name}=${v}`, distance: dist } };
    }
    case 'ref': {
      const target = resolveRef(c, ctx, stack, path);
      return softRec(target, hand, `${path}.ref(${c.name})`, ctx, w, [...stack, c.name], depth + 1);
    }
    case 'seat': {
      const view = seatViewOf(c.seat, ctx);
      return softRec(c.of, view, `${path}.seat(${c.seat})`, ctx, w, stack, depth + 1);
    }
    default:
      throw new ConstraintError('INVALID_CONSTRAINT', `未知约束类型`, path);
  }
}

/** 软拟合分数（仅硬匹配落空时使用，L05） */
export function scoreSoft(c: Constraint, hand: HandView, ctx?: EvalContext): SoftScore {
  const w = weightsOf(ctx);
  const r = softRec(c, hand, 'constraint', ctx, w, [], 0);
  return { score: clamp01(r.score), worst: worstOf(r.worst, r.score) };
}

const SUIT_NAMES: Record<Suit, string> = { S: '黑桃', H: '红心', D: '方块', C: '梅花' };
const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
function suitName(suit: Suit): string {
  return SUIT_NAMES[suit];
}
function cardLabel(card: string): string {
  return `${SUIT_SYMBOL[card[0] as Suit] ?? card[0]}${card.slice(1)}`;
}

/** 人类可读描述（中文；UI 与 LLM prompt 共用） */
export function describe(c: Constraint, ctx?: EvalContext): string {
  switch (c.kind) {
    case 'true':
      return '任意牌';
    case 'false':
      return '不可能条件';
    case 'and':
      if (c.of.length === 0) return '任意牌';
      return c.of.map((x) => describe(x, ctx)).join(' 且 ');
    case 'or':
      if (c.of.length === 0) return '不可能条件';
      return c.of.map((x) => describe(x, ctx)).join(' 或 ');
    case 'not': {
      const inner = c.of;
      if (inner.kind === 'holds' && inner.all !== false && inner.cards.length === 1) {
        return `没有 ${cardLabel(inner.cards[0]!)}`;
      }
      return `不满足（${describe(inner, ctx)}）`;
    }
    case 'hcp':
      return fmtRange(c.min, c.max, ' 点').replace(' 点以上', ' 点以上').replace(' 点以下', ' 点以下');
    case 'suitLength':
      return `${suitName(c.suit)} ${fmtRange(c.min, c.max, ' 张')}`;
    case 'shape':
      return `牌型 ${c.pattern}`;
    case 'holds':
      if (c.all === false) return `持有 ${c.cards.map(cardLabel).join(' ')} 中至少一张`;
      return `持有 ${c.cards.map(cardLabel).join(' ')}`;
    case 'eval': {
      const def = registryOf(ctx).get(c.name);
      const label = def ? def.describe(c.args) : c.name;
      if (c.min === undefined && c.max === undefined) return label;
      return `${label} ${fmtRange(c.min, c.max, '')}`;
    }
    case 'ref': {
      const target = ctx?.refs?.[c.name];
      return target ? describe(target, ctx) : `引用 ${c.name}`;
    }
    case 'seat':
      return `${seatName(c.seat)}：${describe(c.of, ctx)}`;
    default:
      return '未知约束';
  }
}

function seatName(seat: SeatRef): string {
  const map: Record<string, string> = { self: '自己', partner: '搭档', lho: '左手方', rho: '右手方', N: '北', E: '东', S: '南', W: '西' };
  return map[seat] ?? seat;
}

/** 取反（双否消去） */
export function negate(c: Constraint): Constraint {
  if (c.kind === 'not') return c.of;
  return { kind: 'not', of: c };
}

/** 否定下推（De Morgan；数值区间取反保留 not 包装） */
export function toNnf(c: Constraint): Constraint {
  if (c.kind === 'not') {
    const inner = c.of;
    switch (inner.kind) {
      case 'not':
        return toNnf(inner.of);
      case 'and':
        return { kind: 'or', of: inner.of.map((x) => toNnf({ kind: 'not', of: x })) };
      case 'or':
        return { kind: 'and', of: inner.of.map((x) => toNnf({ kind: 'not', of: x })) };
      default:
        return { kind: 'not', of: inner };
    }
  }
  if (c.kind === 'and' || c.kind === 'or') return { kind: c.kind, of: c.of.map(toNnf) };
  return c;
}

export function simplify(c: Constraint): Constraint {
  switch (c.kind) {
    case 'not': {
      const inner = simplify(c.of);
      if (inner.kind === 'not') return inner.of;
      if (inner.kind === 'true') return { kind: 'false' };
      if (inner.kind === 'false') return { kind: 'true' };
      return { kind: 'not', of: inner };
    }
    case 'and':
    case 'or': {
      const flat: Constraint[] = [];
      for (const raw of c.of) {
        const child = simplify(raw);
        if (c.kind === 'and' && child.kind === 'true') continue;
        if (c.kind === 'or' && child.kind === 'false') continue;
        if (child.kind === c.kind) flat.push(...child.of);
        else flat.push(child);
      }
      const seen = new Set<string>();
      const deduped = flat.filter((x) => {
        const key = JSON.stringify(x);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (c.kind === 'and') {
        if (deduped.some((x) => x.kind === 'false')) return { kind: 'false' };
        if (deduped.length === 0) return { kind: 'true' };
        if (deduped.length === 1) return deduped[0]!;
      } else {
        if (deduped.some((x) => x.kind === 'true')) return { kind: 'true' };
        if (deduped.length === 0) return { kind: 'false' };
        if (deduped.length === 1) return deduped[0]!;
      }
      return { kind: c.kind, of: deduped };
    }
    default:
      return c;
  }
}
