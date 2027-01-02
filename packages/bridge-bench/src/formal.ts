import type { SystemDoc, SysRule } from '@hayato/bridge-system';
import type { Constraint } from '@hayato/bridge-constraints';

/**
 * 形式化 L1（设计 11 §2）：规则级 Z3 静态分析（最小实现）。
 * - RULE_CONFLICT：同状态同优先级、同 when、不同叫品且 requires 可同时满足 → 反例手牌
 * - RULE_UNSAT：requires 不可满足 → 必死规则
 * - STATE_GAP：coverage=exhaustive 的状态存在无规则覆盖的手牌 → 反例手牌
 * 仅建模单座位手牌：hcp / suitLength / shape / holds / and / or / not / true / false / ref。
 * eval/seat 等无法静态建模的约束 → 保守跳过（计入 skipped，不误报）。
 */

type Z3Mod = any;
let z3Promise: Promise<Z3Mod> | null = null;
function loadZ3(): Promise<Z3Mod> {
  if (!z3Promise) {
    z3Promise = import('z3-solver').then(async (m: any) => {
      const api = await m.init();
      return new api.Context('main');
    });
  }
  return z3Promise;
}

class Unsupported extends Error {}

const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const;
const HCP: Record<string, number> = { A: 4, K: 3, Q: 2, J: 1, T: 0, '9': 0, '8': 0, '7': 0, '6': 0, '5': 0, '4': 0, '3': 0, '2': 0 };

function cardVarName(suit: string, rank: string): string {
  return `c_${suit}_${rank}`;
}

/** 枚举所有 13 张牌分布，匹配 shape 模式（与 constraints 包语义一致） */
function shapeDistributions(pattern: string, matchShape: (p: string, l: readonly [number, number, number, number]) => boolean): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let s = 0; s <= 13; s += 1) {
    for (let h = 0; h <= 13 - s; h += 1) {
      for (let d = 0; d <= 13 - s - h; d += 1) {
        const c = 13 - s - h - d;
        const l: [number, number, number, number] = [s, h, d, c];
        if (matchShape(pattern, l)) out.push(l);
      }
    }
  }
  return out;
}

class Encoder {
  private Z: Z3Mod;
  private cache = new Map<string, any>();
  private refs: Record<string, Constraint>;
  private shapeMatch: (p: string, l: readonly [number, number, number, number]) => boolean;

  constructor(Z: Z3Mod, refs: Record<string, Constraint>, shapeMatch: (p: string, l: readonly [number, number, number, number]) => boolean) {
    this.Z = Z;
    this.refs = refs;
    this.shapeMatch = shapeMatch;
  }

  private card(suit: string, rank: string): any {
    const name = cardVarName(suit, rank);
    let v = this.cache.get(name);
    if (!v) {
      v = this.Z.Bool.const(name);
      this.cache.set(name, v);
    }
    return v;
  }

  private sumOf(terms: any[]): any {
    if (terms.length === 0) return this.Z.Int.val(0);
    return terms.reduce((a, b) => a.add(b));
  }

  private hcpExpr(): any {
    const terms: any[] = [];
    for (const s of SUITS) {
      for (const r of RANKS) {
        const w = HCP[r]!;
        if (w === 0) continue;
        terms.push(this.Z.If(this.card(s, r), this.Z.Int.val(w), this.Z.Int.val(0)));
      }
    }
    return this.sumOf(terms);
  }

  private lenExpr(suit: string): any {
    const terms: any[] = [];
    for (const r of RANKS) terms.push(this.Z.If(this.card(suit, r), this.Z.Int.val(1), this.Z.Int.val(0)));
    return this.sumOf(terms);
  }

  /** 手牌恰好 13 张的公理（所有查询都要加，否则模型会给出 52 张的“手牌”） */
  thirteenAxiom(): any {
    const Z = this.Z;
    const terms: any[] = [];
    for (const s of SUITS) {
      for (const r of RANKS) terms.push(Z.If(this.card(s, r), Z.Int.val(1), Z.Int.val(0)));
    }
    return this.sumOf(terms).eq(Z.Int.val(13));
  }

  encode(c: Constraint): any {
    const Z = this.Z;
    switch (c.kind) {
      case 'true': return Z.Bool.val(true);
      case 'false': return Z.Bool.val(false);
      case 'and': return Z.And(...c.of.map((x) => this.encode(x)));
      case 'or': return Z.Or(...c.of.map((x) => this.encode(x)));
      case 'not': return Z.Not(this.encode(c.of));
      case 'hcp': {
        const e = this.hcpExpr();
        const parts: any[] = [];
        if (c.min !== undefined) parts.push(e.ge(Z.Int.val(c.min)));
        if (c.max !== undefined) parts.push(e.le(Z.Int.val(c.max)));
        return Z.And(...parts);
      }
      case 'suitLength': {
        const e = this.lenExpr(c.suit);
        const parts: any[] = [];
        if (c.min !== undefined) parts.push(e.ge(Z.Int.val(c.min)));
        if (c.max !== undefined) parts.push(e.le(Z.Int.val(c.max)));
        return Z.And(...parts);
      }
      case 'shape': {
        const dists = shapeDistributions(c.pattern, this.shapeMatch);
        if (dists.length === 0) return Z.Bool.val(false);
        return Z.Or(...dists.map((l) => Z.And(
          this.lenExpr('S').eq(Z.Int.val(l[0])),
          this.lenExpr('H').eq(Z.Int.val(l[1])),
          this.lenExpr('D').eq(Z.Int.val(l[2])),
          this.lenExpr('C').eq(Z.Int.val(l[3])),
        )));
      }
      case 'holds': {
        const parts = c.cards.map((card) => {
          const suit = card[0]!;
          const rank = card.slice(1);
          return this.card(suit, rank);
        });
        if (c.all === false) return Z.Or(...parts);
        return Z.And(...parts);
      }
      case 'ref': {
        const target = this.refs[c.name];
        if (!target) throw new Unsupported(`未知命名约束 ${c.name}`);
        return this.encode(target);
      }
      default:
        throw new Unsupported(`约束类型 ${c.kind} 暂不建模`);
    }
  }
}

function modelHand(model: any, Z: Z3Mod): string {
  const parts: string[] = [];
  for (const suit of ['S', 'H', 'D', 'C']) {
    let s = '';
    for (const rank of RANKS) {
      const name = cardVarName(suit, rank);
      const v = Z.Bool.const(name);
      try {
        const res = model.eval(v, true);
        const b = String(res) === 'true';
        if (b) s += rank;
      } catch {
        // 模型未约束该变量：忽略
      }
    }
    parts.push(s || '-');
  }
  return parts.join('.');
}

export interface FormalIssue {
  code: 'RULE_CONFLICT' | 'RULE_UNSAT' | 'STATE_GAP' | 'SKIPPED';
  stateId: string;
  ruleId?: string;
  ruleIds?: string[];
  detail: string;
  exampleHand?: string;
}

export interface FormalReport {
  issues: FormalIssue[];
  checkedStates: number;
  checkedRules: number;
  skippedRules: number;
}

export async function analyzeRuleForest(doc: SystemDoc): Promise<FormalReport> {
  const { matchShape } = await import('@hayato/bridge-constraints');
  // 高层 API：new Context('main') 返回带 Solver/Bool/Int/And/Or/Not/If 的命名空间对象
  const Z3: Z3Mod = await loadZ3();
  const issues: FormalIssue[] = [];
  let checkedStates = 0;
  let checkedRules = 0;
  let skippedRules = 0;
  const states = [
    ...doc.trees.flatMap((t) => t.states),
    ...Object.values(doc.sharedTrees).flatMap((t) => t.states),
  ];
  for (const state of states) {
    checkedStates += 1;
    const enc = new Encoder(Z3, doc.namedConstraints ?? {}, matchShape as any);
    const encodeRule = (rule: SysRule): any | null => {
      if (!rule.requires) return Z3.Bool.val(true);
      try {
        return enc.encode(rule.requires);
      } catch (error) {
        if (error instanceof Unsupported) return null;
        throw error;
      }
    };
    // 1) 单规则可满足性
    const encoded = new Map<string, any>();
    const staticRules: SysRule[] = [];
    for (const rule of state.rules) {
      if (rule.action) { skippedRules += 1; continue; }
      const e = encodeRule(rule);
      if (e === null) {
        skippedRules += 1;
        issues.push({ code: 'SKIPPED', stateId: state.id, ruleId: rule.id, detail: 'requires 含无法建模的约束（eval/seat），保守跳过' });
        continue;
      }
      checkedRules += 1;
      encoded.set(rule.id, e);
      staticRules.push(rule);
      if (!rule.when) {
        const s = new Z3.Solver();
        s.add(enc.thirteenAxiom());
        s.add(e);
        if ((await s.check()) === 'unsat') {
          issues.push({ code: 'RULE_UNSAT', stateId: state.id, ruleId: rule.id, detail: 'requires 不可满足：规则永远不会命中' });
        }
      }
    }
    // 2) 同状态同优先级、同 when、不同叫品冲突
    for (let i = 0; i < staticRules.length; i += 1) {
      const a = staticRules[i]!;
      for (let j = i + 1; j < staticRules.length; j += 1) {
        const b = staticRules[j]!;
        if ((a.priority ?? 0) !== (b.priority ?? 0)) continue;
        if (a.call === b.call) continue;
        if (JSON.stringify(a.when ?? null) !== JSON.stringify(b.when ?? null)) continue;
        const s = new Z3.Solver();
        s.add(enc.thirteenAxiom());
        s.add(encoded.get(a.id));
        s.add(encoded.get(b.id));
        if ((await s.check()) === 'sat') {
          const model = s.model();
          issues.push({
            code: 'RULE_CONFLICT', stateId: state.id, ruleIds: [a.id, b.id],
            detail: `同优先级(${a.priority ?? 0})不同叫品 ${String(a.call)} / ${String(b.call)} 的 requires 可同时满足`,
            exampleHand: modelHand(model, Z3),
          });
        }
      }
    }
    // 3) exhaustive 状态的覆盖缺口
    if (state.coverage === 'exhaustive' && !state.when) {
      const solvable = staticRules.filter((r) => encoded.has(r.id));
      if (solvable.length === state.rules.filter((r) => !r.action).length && state.rules.every((r) => !r.action)) {
        const s = new Z3.Solver();
        s.add(enc.thirteenAxiom());
        if (solvable.length === 0) {
          s.add(Z3.Bool.val(true));
        } else {
          s.add(Z3.Not(Z3.Or(...solvable.map((r) => encoded.get(r.id)))));
        }
        if ((await s.check()) === 'sat') {
          const model = s.model();
          issues.push({
            code: 'STATE_GAP', stateId: state.id,
            detail: 'coverage=exhaustive 但存在无规则命中的手牌',
            exampleHand: modelHand(model, Z3),
          });
        }
      }
    }
  }
  return { issues, checkedStates, checkedRules, skippedRules };
}
