import type { Card, Suit as CoreSuit } from '@hayato/bridge-core';

export type SeatRef = 'self' | 'partner' | 'lho' | 'rho' | 'N' | 'E' | 'S' | 'W';

export type Constraint =
  | { kind: 'true' }
  | { kind: 'false' }
  | { kind: 'and'; of: Constraint[] }
  | { kind: 'or'; of: Constraint[] }
  | { kind: 'not'; of: Constraint }
  | { kind: 'hcp'; min?: number; max?: number }
  | { kind: 'suitLength'; suit: CoreSuit; min?: number; max?: number; sharp?: boolean }
  | { kind: 'shape'; pattern: string }
  | { kind: 'holds'; cards: Card[]; all?: boolean }
  | { kind: 'eval'; name: string; min?: number; max?: number; args?: Record<string, number | string> }
  | { kind: 'ref'; name: string }
  | { kind: 'seat'; seat: SeatRef; of: Constraint };

export type ConstraintErrorCode =
  | 'INVALID_RANGE'
  | 'INVALID_SHAPE'
  | 'UNKNOWN_EVALUATOR'
  | 'UNKNOWN_REF'
  | 'REF_CYCLE'
  | 'DEPTH_EXCEEDED'
  | 'SEAT_UNAVAILABLE'
  | 'INVALID_CONSTRAINT';

export class ConstraintError extends Error {
  code: ConstraintErrorCode;
  path?: string;
  constructor(code: ConstraintErrorCode, message: string, path?: string) {
    super(message);
    this.name = 'ConstraintError';
    this.code = code;
    this.path = path;
  }
}

const MAX_DEPTH = 16;
const MAX_CHILDREN = 64;
const CARD_RE = /^[SHDC](10|[AKQJT2-9])$/;

export function isCardToken(value: unknown): value is Card {
  return typeof value === 'string' && CARD_RE.test(value);
}

/** 校验约束结构（失败抛 ConstraintError；不做隐式纠正） */
export function validateConstraint(c: unknown, path = 'constraint', depth = 0): void {
  if (depth > MAX_DEPTH) throw new ConstraintError('DEPTH_EXCEEDED', `约束嵌套超过 ${MAX_DEPTH} 层`, path);
  if (!c || typeof c !== 'object') throw new ConstraintError('INVALID_CONSTRAINT', '约束必须是对象', path);
  const node = c as Record<string, unknown>;
  const kind = node.kind;
  switch (kind) {
    case 'true':
    case 'false':
      return;
    case 'and':
    case 'or': {
      const of = node.of;
      if (!Array.isArray(of)) throw new ConstraintError('INVALID_CONSTRAINT', `${kind}.of 必须是数组`, path);
      if (of.length > MAX_CHILDREN) throw new ConstraintError('INVALID_CONSTRAINT', `${kind}.of 超过 ${MAX_CHILDREN} 项`, path);
      of.forEach((child, i) => validateConstraint(child, `${path}.${kind}[${i}]`, depth + 1));
      return;
    }
    case 'not':
      validateConstraint(node.of, `${path}.not`, depth + 1);
      return;
    case 'hcp':
      checkRange(node.min, node.max, 0, 37, path);
      return;
    case 'suitLength': {
      if (!isSuit(node.suit)) throw new ConstraintError('INVALID_CONSTRAINT', 'suit 必须是 S/H/D/C', path);
      checkRange(node.min, node.max, 0, 13, path);
      if (node.sharp !== undefined && typeof node.sharp !== 'boolean') throw new ConstraintError('INVALID_CONSTRAINT', 'sharp 必须是布尔值', path);
      return;
    }
    case 'shape': {
      if (typeof node.pattern !== 'string') throw new ConstraintError('INVALID_SHAPE', 'shape.pattern 必须是字符串', path);
      // 延迟解析，由 parseShape 抛 INVALID_SHAPE（此处调用方 import 会形成环，交给 evaluate 前校验）
      return;
    }
    case 'holds': {
      if (!Array.isArray(node.cards) || node.cards.length === 0) throw new ConstraintError('INVALID_CONSTRAINT', 'holds.cards 必须是非空数组', path);
      const seen = new Set<string>();
      for (const card of node.cards) {
        if (!isCardToken(card)) throw new ConstraintError('INVALID_CONSTRAINT', `holds 含非法牌张：${String(card)}`, path);
        if (seen.has(card)) throw new ConstraintError('INVALID_CONSTRAINT', `holds 含重复牌张：${card}`, path);
        seen.add(card);
      }
      if (node.all !== undefined && typeof node.all !== 'boolean') throw new ConstraintError('INVALID_CONSTRAINT', 'holds.all 必须是布尔值', path);
      return;
    }
    case 'eval': {
      if (typeof node.name !== 'string' || !node.name) throw new ConstraintError('INVALID_CONSTRAINT', 'eval.name 必须是非空字符串', path);
      checkRange(node.min, node.max, -Infinity, Infinity, path);
      return;
    }
    case 'ref': {
      if (typeof node.name !== 'string' || !node.name) throw new ConstraintError('INVALID_CONSTRAINT', 'ref.name 必须是非空字符串', path);
      return;
    }
    case 'seat': {
      if (!isSeatRef(node.seat)) throw new ConstraintError('INVALID_CONSTRAINT', 'seat 必须是 self/partner/lho/rho/N/E/S/W', path);
      validateConstraint(node.of, `${path}.seat`, depth + 1);
      return;
    }
    default:
      throw new ConstraintError('INVALID_CONSTRAINT', `未知约束类型：${String(kind)}`, path);
  }
}

function checkRange(min: unknown, max: unknown, lo: number, hi: number, path: string): void {
  if (min === undefined && max === undefined) throw new ConstraintError('INVALID_RANGE', 'min/max 至少给一个', path);
  for (const [name, v] of [['min', min], ['max', max]] as const) {
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new ConstraintError('INVALID_RANGE', `${name} 必须是整数`, path);
    if (lo !== -Infinity && v < lo) throw new ConstraintError('INVALID_RANGE', `${name}=${v} 小于 ${lo}`, path);
    if (hi !== Infinity && v > hi) throw new ConstraintError('INVALID_RANGE', `${name}=${v} 大于 ${hi}`, path);
  }
  if (typeof min === 'number' && typeof max === 'number' && min > max) {
    throw new ConstraintError('INVALID_RANGE', `min=${min} 大于 max=${max}`, path);
  }
}

function isSuit(value: unknown): value is CoreSuit {
  return value === 'S' || value === 'H' || value === 'D' || value === 'C';
}
function isSeatRef(value: unknown): value is SeatRef {
  return value === 'self' || value === 'partner' || value === 'lho' || value === 'rho' || value === 'N' || value === 'E' || value === 'S' || value === 'W';
}
