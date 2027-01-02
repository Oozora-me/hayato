import type { ConventionDef, SysRule, SysState, SystemDoc } from '@hayato/bridge-system';

export interface ConventionCatalogItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  rules: Array<{ stateId: string; pattern: string; ruleId: string; call?: string; explain?: string }>;
  followUps: Array<{ id: string; pattern: string; description?: string }>;
}

export interface SystemReviewIssue {
  kind: 'missing-follow-up' | 'disabled-on-path' | 'forcing-pass';
  text: string;
}

export function ruleVisible(rule: SysRule, conventions: Record<string, ConventionDef>): boolean {
  if (!rule.convention) return true;
  return conventions[rule.convention]?.enabled !== false;
}

export function visibleRules(state: SysState, conventions: Record<string, ConventionDef>): SysRule[] {
  return state.rules.filter((rule) => ruleVisible(rule, conventions));
}

function stateConvention(state: SysState): string | null {
  if (state.id.startsWith('ogust')) return 'ogust';
  if (state.id.startsWith('rkcb_reply')) return 'rkcb';
  if (state.id === 'checkback_2c_reply' || state.id === 'checkback_2d_reply') return 'two_way_checkback';
  if (state.id.startsWith('splinter')) return 'splinter';
  return null;
}

export function stateVisible(state: SysState, conventions: Record<string, ConventionDef>): boolean {
  const conv = stateConvention(state);
  if (conv && conventions[conv]?.enabled === false) return false;
  if (state.rules.length === 0) return true;
  return visibleRules(state, conventions).length > 0;
}

function allStates(doc: SystemDoc): Array<{ state: SysState; treeId: string }> {
  const main = (doc.trees ?? []).flatMap((tree) => tree.states.map((state) => ({ state, treeId: tree.id })));
  const shared = Object.entries(doc.sharedTrees ?? {}).flatMap(([treeId, tpl]) => tpl.states.map((state) => ({ state, treeId })));
  return [...main, ...shared];
}

export function conventionCatalog(doc: SystemDoc): ConventionCatalogItem[] {
  const states = allStates(doc);
  const byId = new Map(states.map((item) => [item.state.id, item.state]));
  return Object.entries(doc.conventions ?? {}).map(([id, conv]) => {
    const rules = states.flatMap(({ state }) => state.rules
      .filter((rule) => rule.convention === id)
      .map((rule) => ({
        stateId: state.id,
        pattern: state.pattern,
        ruleId: rule.id,
        call: rule.call,
        explain: rule.explain,
      })));
    const followIds = new Set<string>();
    for (const { state } of states) {
      for (const rule of state.rules) {
        if (rule.convention !== id) continue;
        for (const child of rule.children ?? []) {
          if (!child.startsWith('@')) followIds.add(child);
        }
      }
    }
    if (id === 'forcing_1nt') {
      for (const { state } of states) {
        if (state.pattern.includes('1NT') && /1[HS]/.test(state.pattern)) followIds.add(state.id);
      }
    }
    const followUps = [...followIds].map((followId) => {
      const state = byId.get(followId);
      return { id: followId, pattern: state?.pattern ?? followId, description: state?.description };
    });
    return {
      id,
      name: conv.name,
      description: conv.description || conv.name,
      enabled: conv.enabled,
      rules,
      followUps,
    };
  });
}

export function systemReviewIssues(doc: SystemDoc): SystemReviewIssue[] {
  const issues: SystemReviewIssue[] = [];
  const opening = doc.trees[0]?.states.find((state) => state.id === 'st_opening');
  for (const rule of opening?.rules ?? []) {
    if (!/^r_open_[34][cdhs]_preempt$/.test(rule.id)) continue;
    if (!rule.children?.length) {
      issues.push({ kind: 'missing-follow-up', text: `${rule.call} 阻击开叫还没有接到后续局面` });
    }
  }
  for (const { state } of allStates(doc)) {
    if (!stateVisible(state, doc.conventions) ) continue;
    const hidden = state.rules.filter((rule) => !ruleVisible(rule, doc.conventions));
    if (hidden.length > 0 && visibleRules(state, doc.conventions).length === 0) {
      issues.push({ kind: 'disabled-on-path', text: `${state.id} 只含已关闭约定叫` });
    }
    if ((state.id === 'rebid_1h_1nt' || state.id === 'rebid_1s_1nt') && doc.conventions.forcing_1nt?.enabled
        && visibleRules(state, doc.conventions).some((rule) => rule.call === 'P')) {
      issues.push({ kind: 'forcing-pass', text: `${state.id} 在逼叫性 1NT 后仍允许 Pass` });
    }
  }
  return issues;
}
