import { findIllegalStaticRuleCalls } from './legality';
import type { Call } from '@hayato/bridge-core';
import { ALL_CALLS, nextSeat, parseBid } from '@hayato/bridge-core';
import { compileShape } from '@hayato/bridge-constraints';
import type { Constraint } from '@hayato/bridge-constraints';
import { validateConstraint, ConstraintError } from '@hayato/bridge-constraints';
import { compilePattern, matchKeyOf, matchSpecificity, patternSignature } from './pattern';
import { computeCallFacts, evaluateWhen, FACT_KEYS } from './facts';
import type {
  ActionTarget, AlertSpec, CallFacts, ChildRef, CompiledPattern, ConfigValue, ConventionDef, DenySpec, EstablishSpec,
  Issue, LoadedState, LoadedSystem, ResolvedContext, RuleAction, Suit, SysRule, SysState, SysTemplate, SysTree, SystemDoc,
  SystemOverrides, ValidationReport,
} from './types';
import { SystemFormatError, SystemLoadError } from './types';
import { computeCallFacts as _computeCallFacts } from './facts';

export class SystemOverrideError extends Error {
  code = 'INVALID_OVERRIDE' as const;
  constructor(message: string) {
    super(message);
    this.name = 'SystemOverrideError';
  }
}

export class AmbiguousContextError extends Error {
  stateIds: string[];
  auction: Call[];
  constructor(stateIds: string[], auction: Call[]) {
    super(`多个情境同特异性匹配：${stateIds.join(', ')}`);
    this.name = 'AmbiguousContextError';
    this.stateIds = stateIds;
    this.auction = auction;
  }
}

const MAX_STATES = 2000;
const MAX_RULES = 10000;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function normalizeAlert(raw: unknown, path: string, issues: Issue[]): AlertSpec | undefined {
  if (raw === undefined || raw === null || raw === false) return undefined;
  if (raw === true) return { required: true };
  const obj = asRecord(raw);
  if (!obj) {
    issues.push({ code: 'SCHEMA_INVALID', severity: 'error', path, message: 'alert 必须是布尔值或对象' });
    return undefined;
  }
  const required = obj.required !== false;
  const text = typeof obj.text === 'string' ? obj.text : undefined;
  return text !== undefined ? { required, text } : { required };
}

const ACTION_TARGETS = ['partner_suit', 'my_suit', 'agreed_suit'];
const BID_SUITS = ['S', 'H', 'D', 'C', 'NT', 'partner_suit', 'my_suit', 'agreed_suit', 'unbid', 'cue'];

function normalizeAction(raw: unknown, path: string, issues: Issue[]): RuleAction | null {
  const obj = asRecord(raw);
  if (!obj) {
    issues.push({ code: 'ACTION_INVALID', severity: 'error', path, message: 'action 必须是对象' });
    return null;
  }
  const kind = obj.kind;
  const checkLevel = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7);
  if (kind === 'raise') {
    const target = obj.target;
    if (target !== undefined && !ACTION_TARGETS.includes(String(target))) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.target`, message: `raise.target 非法：${String(target)}` });
      return null;
    }
    if (!checkLevel(obj.level)) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.level`, message: 'raise.level 必须是 1-7 的整数' });
      return null;
    }
    return { kind: 'raise', ...(target !== undefined ? { target: target as ActionTarget } : {}), ...(obj.level !== undefined ? { level: obj.level as number } : {}) };
  }
  if (kind === 'bid') {
    if (typeof obj.suit !== 'string' || !BID_SUITS.includes(obj.suit)) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.suit`, message: `bid.suit 非法：${String(obj.suit)}` });
      return null;
    }
    if (!checkLevel(obj.level)) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.level`, message: 'bid.level 必须是 1-7 的整数' });
      return null;
    }
    return { kind: 'bid', suit: obj.suit as Extract<RuleAction, { kind: 'bid' }>['suit'], ...(obj.level !== undefined ? { level: obj.level as number } : {}) };
  }
  if (kind === 'cheapest') {
    let strains: Array<Suit | 'NT'> | undefined;
    if (obj.strains !== undefined) {
      if (!Array.isArray(obj.strains) || obj.strains.some((x) => !['S', 'H', 'D', 'C', 'NT'].includes(String(x)))) {
        issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.strains`, message: 'cheapest.strains 非法' });
        return null;
      }
      strains = obj.strains as Array<Suit | 'NT'>;
    }
    if (!(obj.minLevel === undefined || (typeof obj.minLevel === 'number' && Number.isInteger(obj.minLevel) && obj.minLevel >= 1 && obj.minLevel <= 7))) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.minLevel`, message: 'cheapest.minLevel 必须是 1-7 的整数' });
      return null;
    }
    return { kind: 'cheapest', ...(strains ? { strains } : {}), ...(obj.minLevel !== undefined ? { minLevel: obj.minLevel as number } : {}) };
  }
  if (kind === 'cue') return { kind: 'cue' };
  issues.push({ code: 'ACTION_INVALID', severity: 'error', path: `${path}.kind`, message: `未知 action.kind：${String(kind)}` });
  return null;
}

function normalizeDenies(raw: unknown, path: string, issues: Issue[]): DenySpec[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    issues.push({ code: 'SCHEMA_INVALID', severity: 'error', path, message: 'denies 必须是数组' });
    return undefined;
  }
  const out: DenySpec[] = [];
  raw.forEach((item, i) => {
    const obj = asRecord(item);
    if (!obj) {
      issues.push({ code: 'SCHEMA_INVALID', severity: 'error', path: `${path}[${i}]`, message: 'denies 条目必须是约束对象或 {constraint,text}' });
      return;
    }
    if (typeof obj.kind === 'string') {
      out.push({ constraint: item as Constraint });
    } else {
      const entry: DenySpec = {};
      if (typeof obj.text === 'string') entry.text = obj.text;
      if (obj.constraint !== undefined) entry.constraint = obj.constraint as Constraint;
      if (obj.strength === 'strong' || obj.strength === 'soft') entry.strength = obj.strength;
      out.push(entry);
    }
  });
  return out;
}

/** 归一化体系文档（补默认值、alert/denies 形态、conventions 形态）；结构性错误抛 SystemFormatError */
export function normalizeSystemDoc(input: unknown): SystemDoc {
  const issues: Issue[] = [];
  const raw = asRecord(input);
  if (!raw) throw new SystemFormatError('体系文档必须是对象');
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    throw new SystemFormatError(`不支持的 schemaVersion：${String(raw.schemaVersion)}`);
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) throw new SystemFormatError('体系缺少 id');
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new SystemFormatError('体系缺少 name');
  if (!Array.isArray(raw.trees)) throw new SystemFormatError('体系缺少 trees 数组');

  const normalizeRule = (ruleRaw: unknown, path: string): SysRule => {
    const r = asRecord(ruleRaw);
    if (!r) throw new SystemFormatError(`${path} 不是对象`);
    if (typeof r.id !== 'string' || !r.id) throw new SystemFormatError(`${path} 缺少 id`);
    const hasCall = typeof r.call === 'string';
    const hasAction = r.action !== undefined;
    if (hasCall === hasAction) {
      issues.push({ code: 'ACTION_INVALID', severity: 'error', path, message: '规则必须且只能提供 call 或 action 之一' });
    }
    const rule: SysRule = { id: r.id };
    if (hasCall) rule.call = r.call as Call;
    if (hasAction) {
      const action = normalizeAction(r.action, `${path}.action`, issues);
      if (action) rule.action = action;
    }
    if (r.priority !== undefined) {
      if (typeof r.priority !== 'number' || !Number.isInteger(r.priority)) issues.push({ code: 'INVALID_PRIORITY', severity: 'error', path: `${path}.priority`, message: 'priority 必须是整数' });
      else rule.priority = r.priority;
    }
    if (r.when !== undefined) rule.when = r.when as CallFacts;
    if (r.requires !== undefined) rule.requires = r.requires as Constraint;
    if (r.shows !== undefined) rule.shows = r.shows as Constraint;
    const denies = normalizeDenies(r.denies, `${path}.denies`, issues);
    if (denies) rule.denies = denies;
    if (r.alert !== undefined) {
      const alert = normalizeAlert(r.alert, `${path}.alert`, issues);
      if (alert) rule.alert = alert;
    }
    if (r.establishes !== undefined) rule.establishes = r.establishes as EstablishSpec;
    if (r.convention !== undefined) {
      if (typeof r.convention !== 'string') issues.push({ code: 'SCHEMA_INVALID', severity: 'error', path: `${path}.convention`, message: 'convention 必须是字符串' });
      else rule.convention = r.convention;
    }
    if (r.explain !== undefined) rule.explain = String(r.explain);
    if (r.derivedDenies === 'strong' || r.derivedDenies === 'soft' || r.derivedDenies === 'off') rule.derivedDenies = r.derivedDenies;
    if (r.children !== undefined) {
      if (!Array.isArray(r.children) || r.children.some((c) => typeof c !== 'string')) {
        issues.push({ code: 'SCHEMA_INVALID', severity: 'error', path: `${path}.children`, message: 'children 必须是字符串数组' });
      } else {
        rule.children = r.children as ChildRef[];
      }
    }
    return rule;
  };

  const normalizeStates = (statesRaw: unknown, path: string): SysState[] => {
    if (!Array.isArray(statesRaw)) throw new SystemFormatError(`${path} 必须是数组`);
    return statesRaw.map((stRaw, i) => {
      const st = asRecord(stRaw);
      const p = `${path}[${i}]`;
      if (!st) throw new SystemFormatError(`${p} 不是对象`);
      if (typeof st.id !== 'string' || !st.id) throw new SystemFormatError(`${p} 缺少 id`);
      if (typeof st.pattern !== 'string' || !st.pattern) throw new SystemFormatError(`${p} 缺少 pattern`);
      if (!Array.isArray(st.rules)) throw new SystemFormatError(`${p} 缺少 rules 数组`);
      const state: SysState = {
        id: st.id,
        pattern: st.pattern,
        rules: st.rules.map((rule, j) => normalizeRule(rule, `${p}.rules[${j}]`)),
      };
      if (st.when !== undefined) state.when = st.when as CallFacts;
      if (st.priority !== undefined) {
        if (typeof st.priority !== 'number' || !Number.isInteger(st.priority)) {
          issues.push({ code: 'INVALID_PRIORITY', severity: 'error', path: `${p}.priority`, message: 'state.priority 必须是整数' });
        } else {
          state.priority = st.priority;
        }
      }
      if (typeof st.description === 'string') state.description = st.description;
      if (st.coverage === 'exhaustive' || st.coverage === 'partial') state.coverage = st.coverage;
      return state;
    });
  };

  const trees: SysTree[] = (raw.trees as unknown[]).map((tRaw, i) => {
    const t = asRecord(tRaw);
    if (!t) throw new SystemFormatError(`trees[${i}] 不是对象`);
    if (typeof t.id !== 'string' || !t.id) throw new SystemFormatError(`trees[${i}] 缺少 id`);
    const tree: SysTree = { id: t.id, states: normalizeStates(t.states, `trees[${i}].states`) };
    if (typeof t.title === 'string') tree.title = t.title;
    if (typeof t.description === 'string') tree.description = t.description;
    return tree;
  });

  const sharedTrees: Record<string, SysTemplate> = {};
  if (raw.sharedTrees !== undefined) {
    const stObj = asRecord(raw.sharedTrees);
    if (!stObj) throw new SystemFormatError('sharedTrees 必须是对象');
    for (const [name, tplRaw] of Object.entries(stObj)) {
      const tpl = asRecord(tplRaw);
      if (!tpl) throw new SystemFormatError(`sharedTrees.${name} 不是对象`);
      const template: SysTemplate = { states: normalizeStates(tpl.states, `sharedTrees.${name}.states`) };
      if (typeof tpl.title === 'string') template.title = tpl.title;
      sharedTrees[name] = template;
    }
  }

  const config: Record<string, ConfigValue> = {};
  if (raw.config !== undefined) {
    const cfg = asRecord(raw.config);
    if (!cfg) throw new SystemFormatError('config 必须是对象');
    for (const [k, v] of Object.entries(cfg)) {
      if (typeof v !== 'boolean' && typeof v !== 'number' && typeof v !== 'string') throw new SystemFormatError(`config.${k} 必须是布尔/数字/字符串`);
      config[k] = v;
    }
  }

  const conventions: Record<string, ConventionDef> = {};
  if (raw.conventions !== undefined) {
    const conv = asRecord(raw.conventions);
    if (!conv) throw new SystemFormatError('conventions 必须是对象');
    for (const [id, v] of Object.entries(conv)) {
      if (v === undefined || v === null) {
        conventions[id] = { name: id, enabled: false };
        continue;
      }
      if (typeof v === 'boolean') {
        conventions[id] = { name: id, enabled: v };
        continue;
      }
      const obj = asRecord(v);
      if (!obj) throw new SystemFormatError(`conventions.${id} 形态非法`);
      conventions[id] = {
        name: typeof obj.name === 'string' && obj.name ? obj.name : id,
        enabled: obj.enabled === undefined ? true : Boolean(obj.enabled),
        ...(typeof obj.description === 'string' ? { description: obj.description } : {}),
        ...(obj.fallback === 'none' ? { fallback: 'none' as const } : obj.fallback === 'rules' ? { fallback: 'rules' as const } : {}),
      };
    }
  }

  const namedConstraints: Record<string, Constraint> = {};
  if (raw.namedConstraints !== undefined) {
    const nc = asRecord(raw.namedConstraints);
    if (!nc) throw new SystemFormatError('namedConstraints 必须是对象');
    for (const [k, v] of Object.entries(nc)) namedConstraints[k] = v as Constraint;
  }

  // 归一化阶段的非法 alert/denies 也要反映为错误：用临时校验入口传递
  if (issues.length > 0) throw new SystemFormatError('体系文档结构非法', issues);

  return {
    schemaVersion: 1,
    id: raw.id,
    name: raw.name,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    version: typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 1 ? raw.version : 1,
    config,
    conventions,
    namedConstraints,
    trees,
    sharedTrees,
  };
}

function constraintIssues(c: unknown, path: string, issues: Issue[]): void {
  try {
    validateConstraint(c, path);
  } catch (error) {
    if (error instanceof ConstraintError) {
      issues.push({ code: 'INVALID_CONSTRAINT', severity: 'error', path, message: error.message });
      return;
    }
    issues.push({ code: 'INVALID_CONSTRAINT', severity: 'error', path, message: error instanceof Error ? error.message : String(error) });
    return;
  }
  walkConstraintShapes(c as Constraint, path, issues);
  walkConstraintRefs(c as Constraint, path, (name, p) => {
    // 引用存在性由 validateSystem 结合 namedConstraints 检查（此处占位）
    void name;
    void p;
  });
}

function walkConstraintShapes(c: Constraint, path: string, issues: Issue[]): void {
  switch (c.kind) {
    case 'shape':
      try {
        compileShape(c.pattern);
      } catch (error) {
        issues.push({ code: 'INVALID_CONSTRAINT', severity: 'error', path, message: error instanceof Error ? error.message : String(error) });
      }
      return;
    case 'and':
    case 'or':
      c.of.forEach((child, i) => walkConstraintShapes(child, `${path}.${c.kind}[${i}]`, issues));
      return;
    case 'not':
      walkConstraintShapes(c.of, `${path}.not`, issues);
      return;
    case 'seat':
      walkConstraintShapes(c.of, `${path}.seat`, issues);
      return;
    default:
      return;
  }
}

function walkConstraintRefs(c: Constraint, path: string, cb: (name: string, path: string) => void): void {
  switch (c.kind) {
    case 'ref':
      cb(c.name, path);
      return;
    case 'and':
    case 'or':
      c.of.forEach((child, i) => walkConstraintRefs(child, `${path}.${c.kind}[${i}]`, cb));
      return;
    case 'not':
      walkConstraintRefs(c.of, `${path}.not`, cb);
      return;
    case 'seat':
      walkConstraintRefs(c.of, `${path}.seat`, cb);
      return;
    default:
      return;
  }
}

function refsInConstraint(c: Constraint): string[] {
  const out: string[] = [];
  walkConstraintRefs(c, '', (name) => out.push(name));
  return out;
}

function collectTemplateRefs(doc: SystemDoc): { referenced: Set<string>; dangling: Array<{ path: string; name: string; stateId?: string; ruleId?: string }> } {
  const referenced = new Set<string>();
  const dangling: Array<{ path: string; name: string; stateId?: string; ruleId?: string }> = [];
  const visitState = (state: SysState, path: string) => {
    for (const rule of state.rules) {
      for (const child of rule.children ?? []) {
        if (child.startsWith('@')) {
          const name = child.slice(1);
          if (name in doc.sharedTrees) referenced.add(name);
          else dangling.push({ path: `${path}.rules(${rule.id}).children`, name, stateId: state.id, ruleId: rule.id });
        }
      }
    }
  };
  for (const tree of doc.trees) tree.states.forEach((s, i) => visitState(s, `trees[${tree.id}].states[${i}]`));
  // 模板之间的引用闭包
  let changed = true;
  while (changed) {
    changed = false;
    for (const name of [...referenced]) {
      const tpl = doc.sharedTrees[name];
      if (!tpl) continue;
      tpl.states.forEach((state, i) => {
        for (const rule of state.rules) {
          for (const child of rule.children ?? []) {
            if (child.startsWith('@')) {
              const refName = child.slice(1);
              if (refName in doc.sharedTrees) {
                if (!referenced.has(refName)) {
                  referenced.add(refName);
                  changed = true;
                }
              } else {
                dangling.push({ path: `sharedTrees.${name}.states[${i}].rules(${rule.id}).children`, name: refName, stateId: state.id, ruleId: rule.id });
              }
            }
          }
        }
      });
    }
  }
  return { referenced, dangling };
}

function detectTemplateCycles(doc: SystemDoc): string[][] {
  const cycles: string[][] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const dfs = (name: string) => {
    if (visited.has(name)) return;
    if (visiting.has(name)) {
      cycles.push([...stack.slice(stack.indexOf(name)), name]);
      return;
    }
    visiting.add(name);
    stack.push(name);
    const tpl = doc.sharedTrees[name];
    if (tpl) {
      for (const state of tpl.states) {
        for (const rule of state.rules) {
          for (const child of rule.children ?? []) {
            if (child.startsWith('@') && child.slice(1) in doc.sharedTrees) dfs(child.slice(1));
          }
        }
      }
    }
    stack.pop();
    visiting.delete(name);
    visited.add(name);
  };
  for (const name of Object.keys(doc.sharedTrees)) dfs(name);
  return cycles;
}

function checkFactKeys(when: CallFacts, path: string, issues: Issue[], stateId?: string, ruleId?: string): void {
  const known = new Set(FACT_KEYS);
  const walk = (w: CallFacts, p: string): void => {
    for (const [k, v] of Object.entries(w)) {
      if (v === undefined) continue;
      if (!known.has(k)) {
        issues.push({ code: 'UNKNOWN_FACT_KEY', severity: 'error', path: `${p}.${k}`, message: `when 使用了未知事实键：${k}`, ...(stateId ? { stateId } : {}), ...(ruleId ? { ruleId } : {}) });
      }
      if (k === 'all' || k === 'any') {
        if (Array.isArray(v)) v.forEach((sub, i) => walk(sub as CallFacts, `${p}.${k}[${i}]`));
      } else if (k === 'not') {
        if (v && typeof v === 'object') walk(v as CallFacts, `${p}.not`);
      }
    }
  };
  walk(when, path);
}

/** 结构校验（L04 §7）：不依赖求解器，编辑器/加载前可跑 */
export function validateSystem(docInput: SystemDoc): ValidationReport {
  const issues: Issue[] = [];
  let doc: SystemDoc;
  try {
    doc = normalizeSystemDoc(docInput);
  } catch (error) {
    const list = error instanceof SystemFormatError && error.issues.length > 0 ? error.issues : [{ code: 'SCHEMA_INVALID', severity: 'error' as const, path: '', message: error instanceof Error ? error.message : String(error) }];
    return { ok: false, errors: list, warnings: [], stats: { states: 0, rules: 0, conventions: 0, templates: 0 } };
  }
  const add = (issue: Issue) => issues.push(issue);

  const { referenced } = collectTemplateRefs(doc);
  for (const { path, name } of collectTemplateRefs(doc).dangling) {
    if (name in doc.sharedTrees) continue;
    add({ code: 'UNKNOWN_TEMPLATE', severity: 'error', path, message: `children 引用了不存在的共享子树：@${name}` });
  }
  for (const cycle of detectTemplateCycles(doc)) {
    add({ code: 'TEMPLATE_CYCLE', severity: 'error', path: 'sharedTrees', message: `共享子树循环引用：${cycle.join(' → ')}` });
  }
  const allStateIds = new Set<string>();
  const allRuleIds = new Set<string>();
  const patternSignatures = new Map<string, string>();
  let stateCount = 0;
  let ruleCount = 0;
  const allStates: Array<{ state: SysState; path: string; template?: string }> = [];

  for (const tree of doc.trees) {
    tree.states.forEach((state, i) => allStates.push({ state, path: `trees[${tree.id}].states[${i}]` }));
  }
  for (const [name, tpl] of Object.entries(doc.sharedTrees)) {
    const isReferenced = referenced.has(name);
    tpl.states.forEach((state, i) => {
      allStates.push({ state, path: `sharedTrees.${name}.states[${i}]`, template: name });
      if (!isReferenced) {
        add({ code: 'UNREACHABLE_STATE', severity: 'warn', path: `sharedTrees.${name}`, message: `共享子树 @${name} 未被任何 children 引用`, stateId: state.id });
      }
    });
  }
  stateCount = allStates.length;
  const knownStateIds = new Set(allStates.map((s) => s.state.id));

  const patternTokens = (alt: { tokens: Array<{ kind: string; call?: string }> }) => alt.tokens.map((token) => (token.kind === 'any' ? '*' : token.call ?? '*'));

  for (const { state, path, template } of allStates) {
    if (allStateIds.has(state.id)) add({ code: 'DUPLICATE_STATE_ID', severity: 'error', path, message: `state id 重复：${state.id}`, stateId: state.id });
    allStateIds.add(state.id);
    if (state.rules.length === 0) add({ code: 'EMPTY_STATE', severity: 'warn', path, message: `状态 ${state.id} 没有规则`, stateId: state.id });
    if (state.when) checkFactKeys(state.when, `${path}.when`, issues, state.id);
    const cp = compilePattern(state.pattern);
    if (!cp) {
      const trimmed = state.pattern.trim();
      const code = trimmed.endsWith('?') ? 'INVALID_PATTERN' : 'PATTERN_NOT_TERMINATED';
      add({ code, severity: 'error', path: `${path}.pattern`, message: `pattern 非法：${state.pattern}`, stateId: state.id });
    } else {
      const sig = patternSignature(cp);
      const prev = patternSignatures.get(sig);
      if (prev) add({ code: 'DUPLICATE_COMPILED_PATTERN', severity: 'error', path: `${path}.pattern`, message: `状态 ${state.id} 与 ${prev} 的 pattern 编译结果相同`, stateId: state.id });
      else patternSignatures.set(sig, state.id);
    }
    const samePriority = new Map<string, { calls: Set<string>; ruleIds: string[] }>();
    for (const rule of state.rules) {
      ruleCount += 1;
      if (allRuleIds.has(rule.id)) add({ code: 'DUPLICATE_RULE_ID', severity: 'error', path: `${path}.rules(${rule.id})`, message: `rule id 重复：${rule.id}`, stateId: state.id, ruleId: rule.id });
      allRuleIds.add(rule.id);
      if (rule.call !== undefined && !(ALL_CALLS as readonly string[]).includes(rule.call)) {
        add({ code: 'INVALID_CALL', severity: 'error', path: `${path}.rules(${rule.id}).call`, message: `非法叫品：${String(rule.call)}`, stateId: state.id, ruleId: rule.id });
      }
      if (rule.action && (rule.children?.length ?? 0) > 0) {
        add({ code: 'ACTION_CHILDREN_UNSUPPORTED', severity: 'error', path: `${path}.rules(${rule.id}).children`, message: 'action 规则不允许声明 children（后续由带守卫的后缀状态承接）', stateId: state.id, ruleId: rule.id });
      }
      if (rule.when) checkFactKeys(rule.when, `${path}.rules(${rule.id}).when`, issues, state.id, rule.id);
      if (rule.priority === undefined) add({ code: 'DEFAULT_PRIORITY', severity: 'warn', path: `${path}.rules(${rule.id})`, message: '规则未写 priority，按 0 处理', stateId: state.id, ruleId: rule.id });
      const priority = rule.priority ?? 0;
      if (rule.requires) {
        const before = issues.length;
        constraintIssues(rule.requires, `${path}.rules(${rule.id}).requires`, issues);
        for (let k = before; k < issues.length; k += 1) issues[k] = { ...issues[k]!, stateId: state.id, ruleId: rule.id };
        checkNamedRefs(rule.requires, doc, `${path}.rules(${rule.id}).requires`, issues, state.id, rule.id);
      }
      if (rule.shows) {
        const before = issues.length;
        constraintIssues(rule.shows, `${path}.rules(${rule.id}).shows`, issues);
        for (let k = before; k < issues.length; k += 1) issues[k] = { ...issues[k]!, stateId: state.id, ruleId: rule.id };
        checkNamedRefs(rule.shows, doc, `${path}.rules(${rule.id}).shows`, issues, state.id, rule.id);
      }
      for (const [j, deny] of (rule.denies ?? []).entries()) {
        if (deny.constraint) {
          constraintIssues(deny.constraint, `${path}.rules(${rule.id}).denies[${j}]`, issues);
          checkNamedRefs(deny.constraint, doc, `${path}.rules(${rule.id}).denies[${j}]`, issues, state.id, rule.id);
        }
      }
      if (rule.convention) {
        if (!(rule.convention in doc.conventions)) {
          add({ code: 'UNKNOWN_CONVENTION', severity: 'error', path: `${path}.rules(${rule.id}).convention`, message: `未声明的约定叫：${rule.convention}`, stateId: state.id, ruleId: rule.id });
        }
        if (!rule.alert || rule.alert.required !== true || !rule.alert.text) {
          add({ code: 'MISSING_ALERT', severity: 'error', path: `${path}.rules(${rule.id}).alert`, message: `带约定叫 ${rule.convention} 的规则必须提供 alert.required=true 与文本`, stateId: state.id, ruleId: rule.id });
        }
      }
      if (!rule.explain) add({ code: 'MISSING_EXPLAIN', severity: 'warn', path: `${path}.rules(${rule.id}).explain`, message: '规则缺少 explain（引擎将自动拼）', stateId: state.id, ruleId: rule.id });
      if (rule.establishes?.agreedSuit === 'bid') {
        const bid = rule.call ? parseBid(rule.call) : null;
        if (!bid || bid.denom === 'NT') {
          if (rule.call) add({ code: 'AGREED_SUIT_ON_NT', severity: 'error', path: `${path}.rules(${rule.id}).establishes`, message: 'agreedSuit:"bid" 不能用于 NT 叫品', stateId: state.id, ruleId: rule.id });
        }
      }
      for (const field of ['asking', 'answers'] as const) {
        const id = rule.establishes?.[field];
        if (id && !(id in doc.conventions)) add({ code: 'UNKNOWN_CONVENTION', severity: 'error', path: `${path}.rules(${rule.id}).establishes.${field}`, message: `未声明的约定叫：${id}`, stateId: state.id, ruleId: rule.id });
      }
      if (rule.when?.config) {
        for (const key of Object.keys(rule.when.config)) {
          if (!(key in doc.config)) add({ code: 'UNKNOWN_CONFIG_KEY', severity: 'warn', path: `${path}.rules(${rule.id}).when.config`, message: `when.config 引用了未定义的配置项：${key}`, stateId: state.id, ruleId: rule.id });
        }
      }
      for (const child of rule.children ?? []) {
        if (child.startsWith('@')) continue;
        if (!knownStateIds.has(child)) {
          add({ code: 'DANGLING_CHILD', severity: 'error', path: `${path}.rules(${rule.id}).children`, message: `children 引用了不存在的 state：${child}`, stateId: state.id, ruleId: rule.id });
        }
      }
      if (rule.establishes?.asking || rule.establishes?.answers) {
        // 约定叫声明检查已在上方
      }
      const key = `${priority}|${JSON.stringify(rule.when ?? null)}|${JSON.stringify(rule.requires ?? null)}`;
      const entry = samePriority.get(key) ?? { calls: new Set<string>(), ruleIds: [] };
      entry.calls.add(rule.call ?? `action:${JSON.stringify(rule.action)}`);
      entry.ruleIds.push(rule.id);
      samePriority.set(key, entry);
    }
    for (const entry of samePriority.values()) {
      if (entry.calls.size > 1) {
        add({ code: 'CONFLICTING_RULES', severity: 'error', path, message: `同状态同优先级且条件相同的规则叫出不同叫品：${entry.ruleIds.join(', ')}`, stateId: state.id });
      }
    }
    // 约定关闭替代矩阵：带 convention 的规则必须有同叫品非约定规则或 convention_disabled 守卫，或约定声明 fallback:'none'
    const stateRules = state.rules;
    for (const rule of stateRules) {
      if (!rule.convention) continue;
      const conv = doc.conventions[rule.convention];
      if (conv?.fallback === 'none') continue;
      const notice = (r: SysRule) => {
        if (r.convention) return false;
        if (rule.call !== undefined) return r.call === rule.call;
        return JSON.stringify(r.action) === JSON.stringify(rule.action);
      };
      const hasAlternative = stateRules.some((r) => r.id !== rule.id && notice(r) && (!r.when || true));
      const hasDisabledGuard = state.rules.some((r) => {
        const cd = r.when?.convention_disabled;
        const ids = cd === undefined ? [] : Array.isArray(cd) ? cd : [cd];
        return ids.includes(rule.convention!) && (r.convention === undefined);
      });
      if (!hasAlternative && !hasDisabledGuard) {
        add({ code: 'CONVENTION_NO_ALTERNATIVE', severity: 'error', path: `${path}.rules(${rule.id}).convention`, message: `约定规则 ${rule.id}（${rule.convention} 叫品 ${String(rule.call ?? JSON.stringify(rule.action))}）关闭后无自然替代（补非约定同叫品规则、convention_disabled 守卫，或声明 conventions.${rule.convention}.fallback='none'）`, stateId: state.id, ruleId: rule.id });
      }
    }
    // 子 state pattern 前缀校验。父/子都可能含 (2C|2D) 这类展开，任一展开能接上即视为匹配。
    if (cp) {
      for (const rule of state.rules) {
        if (!rule.call) continue;
        for (const child of rule.children ?? []) {
          if (child.startsWith('@')) continue;
          const target = allStates.find((s) => s.state.id === child);
          if (!target) continue;
          const childCp = compilePattern(target.state.pattern);
          if (!childCp) continue;
          const parentAlts = cp.alternatives.filter((alt) => alt.anchored && !alt.quantifier);
          const childAlts = childCp.alternatives.filter((alt) => alt.anchored && !alt.quantifier);
          if (parentAlts.length === 0 || childAlts.length === 0) continue;
          const matched = parentAlts.some((parentAlt) => {
            const expected = [...patternTokens(parentAlt), rule.call];
            return childAlts.some((childAlt) => {
              const actual = patternTokens(childAlt);
              return expected.every((tok, i) => actual[i] === tok || actual[i] === '*');
            });
          });
          if (!matched) {
            add({ code: 'CHILD_PATTERN_MISMATCH', severity: 'warn', path: `${path}.rules(${rule.id}).children`, message: `子状态 ${child} 的 pattern「${target.state.pattern}」接不上「${state.pattern}」之后的 ${rule.call}`, stateId: state.id, ruleId: rule.id });
          }
        }
      }
    }
    void template;
  }

  // 引用环路：namedConstraints
  const refGraph = new Map<string, string[]>();
  for (const [name, c] of Object.entries(doc.namedConstraints)) refGraph.set(name, refsInConstraint(c));
  const reportedCycles = new Set<string>();
  const dfsRef = (name: string, stack: string[]) => {
    if (stack.includes(name)) {
      const key = [...stack.slice(stack.indexOf(name)), name].join('>');
      if (!reportedCycles.has(key)) {
        reportedCycles.add(key);
        add({ code: 'INVALID_CONSTRAINT', severity: 'error', path: `namedConstraints.${name}`, message: `约束引用成环：${[...stack.slice(stack.indexOf(name)), name].join(' → ')}` });
      }
      return;
    }
    for (const next of refGraph.get(name) ?? []) if (refGraph.has(next)) dfsRef(next, [...stack, name]);
  };
  for (const name of refGraph.keys()) dfsRef(name, []);

  // 状态 v2 静态歧义检查：两个状态存在可重叠的 alt 且取得相同特异性、且 priority 相同
  {
    type AltSig = { anchored: boolean; len: number; literalCount: number; sets: Array<Set<string> | null> };
    const sigsOf = (state: SysState): AltSig[] => {
      const cp = compilePattern(state.pattern);
      if (!cp) return [];
      return cp.alternatives.filter((a) => !a.quantifier).map((alt) => ({
        anchored: alt.anchored,
        len: alt.tokens.length,
        literalCount: alt.literalCount,
        sets: alt.tokens.map((t) => (t.kind === 'any' ? null : new Set([t.call!]))),
      }));
    };
    const altOverlaps = (a: AltSig, b: AltSig): boolean => {
      if (a.anchored !== b.anchored || a.len !== b.len) return false;
      for (let i = 0; i < a.len; i += 1) {
        const sa = a.sets[i];
        const sb = b.sets[i];
        if (!sa || !sb) continue;
        let ok = false;
        for (const c of sa) if (sb.has(c)) { ok = true; break; }
        if (!ok) return false;
      }
      return true;
    };
    const overlapPairs = new Set<string>();
    const stateAltSigs = allStates.map(({ state }) => ({ state, sigs: sigsOf(state) }));
    for (let i = 0; i < stateAltSigs.length; i += 1) {
      for (let j = i + 1; j < stateAltSigs.length; j += 1) {
        const A = stateAltSigs[i]!;
        const B = stateAltSigs[j]!;
        const pa = A.state.priority ?? 0;
        const pb = B.state.priority ?? 0;
        if (pa !== pb) continue;
        for (const sa of A.sigs) {
          for (const sb of B.sigs) {
            if (!altOverlaps(sa, sb)) continue;
            const specA = (sa.anchored ? 1000 : 0) + sa.literalCount * 10 + sa.len;
            const specB = (sb.anchored ? 1000 : 0) + sb.literalCount * 10 + sb.len;
            if (specA !== specB) continue;
            const key = [A.state.id, B.state.id].sort().join('~');
            if (overlapPairs.has(key)) continue;
            overlapPairs.add(key);
            add({
              code: 'POTENTIAL_STATE_AMBIGUITY',
              severity: 'error',
              path: `states(${A.state.id},${B.state.id})`,
              message: `状态 ${A.state.id} 与 ${B.state.id} 可能以相同特异性 ${specA} 同时命中（priority 均为 ${pa}），请用 state.when 守卫或不同 priority 区分`,
              stateId: A.state.id,
            });
          }
        }
      }
    }
  }

  if (stateCount > MAX_STATES || ruleCount > MAX_RULES) {
    add({ code: 'SYSTEM_TOO_LARGE', severity: 'error', path: '', message: `体系过大：${stateCount} states / ${ruleCount} rules` });
  }

  // 形式化 L0：静态规则合法性（规则叫品必须高于状态分支最高叫；证明不了的保守跳过）
  for (const bad of findIllegalStaticRuleCalls(doc)) {
    add({
      code: 'RULE_CALL_ILLEGAL',
      severity: 'error',
      path: `states(${bad.stateId}).rules(${bad.ruleId}).call`,
      message: bad.reason,
      stateId: bad.stateId,
      ruleId: bad.ruleId,
    });
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warn');
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: { states: stateCount, rules: ruleCount, conventions: Object.keys(doc.conventions).length, templates: Object.keys(doc.sharedTrees).length },
  };
}

function checkNamedRefs(c: Constraint, doc: SystemDoc, path: string, issues: Issue[], stateId: string, ruleId: string): void {
  walkConstraintRefs(c, path, (name, p) => {
    if (!(name in doc.namedConstraints)) {
      issues.push({ code: 'INVALID_CONSTRAINT', severity: 'error', path: p, message: `未定义的命名约束：${name}`, stateId, ruleId });
    }
  });
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function configDigest(config: Record<string, ConfigValue>, conventions: Record<string, ConventionDef>): string {
  const payload = canonicalJson({
    config,
    conventions: Object.fromEntries(Object.entries(conventions).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.enabled])),
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function resolveOverrides(doc: SystemDoc, overrides?: SystemOverrides): { config: Record<string, ConfigValue>; conventions: Record<string, ConventionDef> } {
  const config: Record<string, ConfigValue> = { ...doc.config };
  const conventions: Record<string, ConventionDef> = Object.fromEntries(Object.entries(doc.conventions).map(([k, v]) => [k, { ...v }]));
  if (overrides?.config) {
    for (const [k, v] of Object.entries(overrides.config)) {
      if (!(k in doc.config)) throw new SystemOverrideError(`未知配置项：${k}`);
      if (typeof v !== typeof doc.config[k]) throw new SystemOverrideError(`配置项 ${k} 类型不匹配（需要 ${typeof doc.config[k]}）`);
      config[k] = v as ConfigValue;
    }
  }
  if (overrides?.conventions) {
    for (const [k, v] of Object.entries(overrides.conventions)) {
      if (!(k in conventions)) throw new SystemOverrideError(`未知约定叫：${k}`);
      conventions[k] = { ...conventions[k]!, enabled: Boolean(v) };
    }
  }
  return { config, conventions };
}

export function patchSystemOverrides(overrides: SystemOverrides | undefined, patch: SystemOverrides): SystemOverrides {
  const out: SystemOverrides = {};
  const config = { ...(overrides?.config ?? {}), ...(patch.config ?? {}) };
  const conventions = { ...(overrides?.conventions ?? {}), ...(patch.conventions ?? {}) };
  if (Object.keys(config).length > 0) out.config = config;
  if (Object.keys(conventions).length > 0) out.conventions = conventions;
  return out;
}

export function stateKeyOf(
  auction: readonly Call[],
  dealer: 'N' | 'E' | 'S' | 'W',
  opts?: { vulnerability?: string; configDigest?: string },
): string {
  const calls = auction.map((c, i) => `${nextSeat(dealer, i)}:${c}`).join(' ');
  return `${dealer}|${opts?.vulnerability ?? '-'}|${opts?.configDigest ?? '-'}|${calls}`;
}

export function loadSystem(docInput: SystemDoc, opts?: { overrides?: SystemOverrides }): LoadedSystem {
  const doc = normalizeSystemDoc(docInput);
  const report = validateSystem(doc);
  if (!report.ok) throw new SystemLoadError(`体系「${doc.name}」校验失败：${report.errors[0]?.message ?? '未知错误'}`, report.errors);
  const { config, conventions } = resolveOverrides(doc, opts?.overrides);
  const digest = configDigest(config, conventions);
  const { referenced } = collectTemplateRefs(doc);
  const states: LoadedState[] = [];
  const seen = new Set<string>();
  const pushState = (treeId: string, state: SysState, template?: string) => {
    if (seen.has(state.id)) return;
    seen.add(state.id);
    const cp = compilePattern(state.pattern);
    const compiled: CompiledPattern[] = cp ? [cp] : [];
    states.push({ id: state.id, treeId, state, compiled, ...(template ? { template } : {}) });
  };
  for (const tree of doc.trees) for (const state of tree.states) pushState(tree.id, state);
  for (const name of referenced) {
    const tpl = doc.sharedTrees[name];
    if (!tpl) continue;
    for (const state of tpl.states) pushState(`@${name}`, state, name);
  }
  const rulesById = new Map<string, { rule: SysRule; state: LoadedState }>();
  for (const loaded of states) {
    for (const rule of loaded.state.rules) {
      if (!rulesById.has(rule.id)) rulesById.set(rule.id, { rule, state: loaded });
    }
  }
  const loaded: LoadedSystem = {
    doc,
    version: doc.version,
    config,
    conventions,
    configDigest: digest,
    states,
    rulesById,
    isConventionEnabled: (id: string) => Boolean(conventions[id]?.enabled),
    resolveContext: (auction, dealer, seat) => resolveContext(loaded, auction, dealer, seat),
  };
  return loaded;
}

export function resolveContext(
  loaded: LoadedSystem,
  auction: readonly Call[],
  dealer: 'N' | 'E' | 'S' | 'W',
  seat: 'N' | 'E' | 'S' | 'W',
  opts?: { sideState?: import('./types').SideState; facts?: CallFacts },
): ResolvedContext | null {
  const matchKey = matchKeyOf(auction);
  const facts = opts?.facts ?? computeCallFacts({ auction, dealer, seat, system: loaded, sideState: opts?.sideState });
  const whenOpts = { isConventionEnabled: loaded.isConventionEnabled, config: loaded.config };
  interface Cand { state: LoadedState; spec: number; priority: number }
  const candidates: Cand[] = [];
  for (const state of loaded.states) {
    let stateSpec: number | null = null;
    for (const cp of state.compiled) {
      const spec = matchSpecificity(cp, matchKey, auction);
      if (spec !== null && (stateSpec === null || spec > stateSpec)) stateSpec = spec;
    }
    if (stateSpec === null) continue;
    if (state.state.when && !evaluateWhen(state.state.when, facts, whenOpts).ok) continue;
    candidates.push({ state, spec: stateSpec, priority: state.state.priority ?? 0 });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.spec - a.spec || b.priority - a.priority);
  const best = candidates[0]!;
  const winners = candidates.filter((c) => c.spec === best.spec && c.priority === best.priority);
  const unique = [...new Map(winners.map((c) => [c.state.id, c.state])).values()];
  if (unique.length > 1) throw new AmbiguousContextError(unique.map((s) => s.id), [...auction]);
  const state = best.state;
  const alternatives = [...new Map(candidates.map((c) => [c.state.id, c.state])).values()];
  return {
    state,
    alternatives,
    stateKey: stateKeyOf(auction, dealer),
    facts,
    trace: { patternSpecificity: best.spec, statePriority: best.priority },
  };
}

void _computeCallFacts;
