'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Code2, Copy, GitBranch,
  Globe, Layers, Lock, Network, Pencil, PlayCircle, Save, Search, ShieldCheck, Sparkles, Trash2, X,
} from 'lucide-react';
import { describe as describeConstraint, type Constraint } from '@hayato/bridge-constraints';
import { exportYaml, importYaml, validateSystem, type CallFacts, type SysRule, type SysState, type SystemDoc } from '@hayato/bridge-system';
import RuleEditor from './rule-editor';
import RuleForestGraph from './rule-forest-graph';
import { AUCTION_PHASES, classifyAuctionPhase } from './auction-phase';
import { conventionCatalog, stateVisible, systemReviewIssues, visibleRules } from './convention-path';
import { Switch } from '@/components/switch';

export interface SystemDetailData {
  id: number;
  slug: string;
  name: string;
  description: string;
  isBuiltin: boolean;
  isPublic: boolean;
  version: number;
  ownerUserId: number | null;
  updatedAt: string;
  stateCount: number;
  ruleCount: number;
  conventionCount: number;
  canEdit: boolean;
  canCopy: boolean;
  definition: SystemDoc;
}

type Selection =
  | { kind: 'state'; treeId: string; stateId: string }
  | { kind: 'template'; templateId: string; stateId: string };

const SUIT_SYM: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

const FACT_LABEL: Record<string, string> = {
  my_role: '我的角色', partner_role: '搭档角色', passed_hand: '我曾 Pass', partner_passed: '搭档 Pass 过',
  partner_bid: '搭档叫过', opponent_bid: '对手叫过', my_calls: '我已叫次数', partner_last_call: '搭档上一叫',
  partner_suit: '搭档花色', last_call: '上一叫', last_call_by: '上一叫来自', last_call_is_pass: '上一叫是 Pass',
  last_call_is_double: '上一叫是加倍', rho_last_call: '右手上一叫', lho_last_call: '左手上一叫', unbid_suits: '未叫花色',
  forcing_active: '逼叫进行中', game_force_active: '进局逼叫中', asking_pending: '问叫待答', agreed_suit: '已约定将牌',
  convention_enabled: '启用约定叫', convention_disabled: '关闭约定叫', config: '配置', all: '全部满足', any: '任一满足', not: '不满足',
};

const ROLE_LABEL: Record<string, string> = { opener: '开叫人', responder: '应叫人', overcaller: '争叫人', advancer: '争叫方搭档', unknown: '未知' };
const SIDE_LABEL: Record<string, string> = { partner: '搭档', opponent: '对手', self: '自己' };

function callLabel(call: string): string {
  if (call === 'P') return 'Pass';
  if (call === 'X') return 'X';
  if (call === 'XX') return 'XX';
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  return m ? `${m[1]}${m[2] === 'NT' ? 'NT' : SUIT_SYM[m[2]!]}` : call;
}

function callTone(call: string): string {
  if (call === 'X' || call === 'XX') return 'border-amber-500/30 bg-amber-500/10 text-amber-700';
  if (call === 'P') return 'border-line bg-surface-2 text-ink-2';
  if (/[HD]$/.test(call)) return 'border-red-500/30 bg-red-500/10 text-red-600';
  if (/NT$/.test(call)) return 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700';
  return 'border-emerald-600/30 bg-emerald-600/10 text-emerald-700';
}

function fmtFactValue(key: string, value: unknown): string {
  if (value === true) return '是';
  if (value === false) return '否';
  if (Array.isArray(value)) return value.map((v) => fmtFactValue(key, v)).join(' / ');
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (key === 'all') return `全部（${Object.entries(obj).map(([k, v]) => `${FACT_LABEL[k] ?? k}=${fmtFactValue(k, v)}`).join('，')}）`;
    if (key === 'any') return `任一（${Object.entries(obj).map(([k, v]) => `${FACT_LABEL[k] ?? k}=${fmtFactValue(k, v)}`).join('，')}）`;
    if (key === 'not') return `非（${Object.entries(obj).map(([k, v]) => `${FACT_LABEL[k] ?? k}=${fmtFactValue(k, v)}`).join('，')}）`;
    return Object.entries(obj).map(([k, v]) => `${FACT_LABEL[k] ?? k}=${fmtFactValue(k, v)}`).join('，');
  }
  if (key === 'my_role' || key === 'partner_role') return ROLE_LABEL[String(value)] ?? String(value);
  if (key === 'last_call_by') return SIDE_LABEL[String(value)] ?? String(value);
  if ((key === 'last_call' || key === 'partner_last_call' || key === 'rho_last_call' || key === 'lho_last_call') && typeof value === 'string' && /^[1-7]/.test(value)) {
    return callLabel(value);
  }
  if (key === 'unbid_suits' && typeof value === 'string') return SUIT_SYM[value] ?? value;
  return String(value);
}

function factChips(when: CallFacts | undefined): string[] {
  if (!when) return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(when)) {
    if (value === undefined || value === null) continue;
    out.push(`${FACT_LABEL[key] ?? key}：${fmtFactValue(key, value)}`);
  }
  return out;
}

function describeC(c: Constraint | undefined, doc: SystemDoc): string | null {
  if (!c) return null;
  try {
    return describeConstraint(c, { refs: doc.namedConstraints ?? {} });
  } catch {
    return '（无法描述）';
  }
}

function priorityTone(p: number): string {
  if (p >= 150) return 'bg-rose-500/10 text-rose-600 border-rose-500/25';
  if (p >= 100) return 'bg-amber-500/10 text-amber-700 border-amber-500/25';
  return 'bg-slate-500/10 text-slate-600 border-slate-500/20';
}

function collectStateOrder(states: SysState[]): Array<{ state: SysState; depth: number }> {
  const map = new Map(states.map((s) => [s.id, s]));
  const incoming = new Set<string>();
  for (const s of states) {
    for (const r of s.rules) {
      for (const c of r.children ?? []) {
        if (!c.startsWith('@') && map.has(c)) incoming.add(c);
      }
    }
  }
  let roots = states.filter((s) => !incoming.has(s.id));
  if (roots.length === 0) roots = states;
  const ordered: Array<{ state: SysState; depth: number }> = [];
  const visited = new Set<string>();
  const visit = (state: SysState, depth: number) => {
    if (visited.has(state.id)) return;
    visited.add(state.id);
    ordered.push({ state, depth });
    for (const r of state.rules) {
      for (const c of r.children ?? []) {
        if (c.startsWith('@')) continue;
        const target = map.get(c);
        if (target) visit(target, depth + 1);
      }
    }
  };
  for (const root of roots) visit(root, 0);
  for (const s of states) if (!visited.has(s.id)) ordered.push({ state: s, depth: 0 });
  return ordered;
}

export default function SystemExplorer({ detail, loggedIn }: { detail: SystemDetailData; loggedIn: boolean }) {
  const router = useRouter();
  const doc = detail.definition;
  const trees = doc.trees ?? [];
  const sharedEntries = Object.entries(doc.sharedTrees ?? {});

  const initialSelection: Selection = useMemo(() => {
    if (trees[0]?.states[0]) return { kind: 'state', treeId: trees[0].id, stateId: trees[0].states[0].id };
    const firstShared = sharedEntries.find(([, t]) => t.states[0]);
    if (firstShared) return { kind: 'template', templateId: firstShared[0], stateId: firstShared[1].states[0]!.id };
    return { kind: 'state', treeId: '', stateId: '' };
  }, [doc]);

  const [selection, setSelection] = useState<Selection>(initialSelection);
  const [tab, setTab] = useState<'rules' | 'conventions'>('rules');
  const [ruleQuery, setRuleQuery] = useState('');
  const [stateQuery, setStateQuery] = useState('');
  const [graphOpen, setGraphOpen] = useState(false);
  const [expandedRules, setExpandedRules] = useState<Set<string>>(() => new Set());
  const [convFilter, setConvFilter] = useState<'all' | 'on' | 'off'>('all');
  const [guideStep, setGuideStep] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [infoOpen, setInfoOpen] = useState(false);
  const [infoName, setInfoName] = useState(detail.name);
  const [infoDesc, setInfoDesc] = useState(detail.description);
  const [infoPublic, setInfoPublic] = useState(detail.isPublic);

  const [jsonOpen, setJsonOpen] = useState(false);
  const [yaml, setYaml] = useState(false);
  const [editing, setEditing] = useState<{ state: SysState; rule: SysRule | null; doc: SystemDoc; version: number } | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const selected = useMemo(() => {
    if (selection.kind === 'state') {
      const tree = trees.find((t) => t.id === selection.treeId);
      const state = tree?.states.find((s) => s.id === selection.stateId);
      return state ? { state, treeTitle: tree?.title || tree?.id || '主树' } : null;
    }
    const tpl = doc.sharedTrees?.[selection.templateId];
    const state = tpl?.states.find((s) => s.id === selection.stateId);
    return state ? { state, treeTitle: `共享模板 · ${tpl?.title || selection.templateId}` } : null;
  }, [selection, doc]);

  const conventions = Object.entries(doc.conventions ?? {});
  const enabledConventions = conventions.filter(([, c]) => c.enabled);
  const catalog = useMemo(() => conventionCatalog(doc), [doc]);
  const reviewIssues = useMemo(() => systemReviewIssues(doc), [doc]);
  const [conventionOpen, setConventionOpen] = useState<string | null>(null);
  const openConvention = catalog.find((item) => item.id === conventionOpen) ?? null;

  function inspectState(stateId: string, preferTreeId?: string) {
    if (preferTreeId) {
      const tree = trees.find((t) => t.id === preferTreeId);
      if (tree?.states.some((s) => s.id === stateId)) {
        setSelection({ kind: 'state', treeId: preferTreeId, stateId });
        setRuleQuery('');
        return;
      }
    }
    for (const tree of trees) {
      if (tree.states.some((s) => s.id === stateId)) {
        setSelection({ kind: 'state', treeId: tree.id, stateId });
        setRuleQuery('');
        return;
      }
    }
    for (const [templateId, tpl] of sharedEntries) {
      if (tpl.states.some((s) => s.id === stateId)) {
        setSelection({ kind: 'template', templateId, stateId });
        setRuleQuery('');
        return;
      }
    }
  }

  function jumpToRef(ref: string) {
    if (ref.startsWith('@')) {
      const templateId = ref.slice(1);
      const tpl = doc.sharedTrees?.[templateId];
      if (tpl?.states[0]) {
        setSelection({ kind: 'template', templateId, stateId: tpl.states[0].id });
        setRuleQuery('');
      }
      return;
    }
    inspectState(ref, selection.kind === 'state' ? selection.treeId : undefined);
  }

  async function apiJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const data = (await res.json().catch(() => ({}))) as T & { error?: string; details?: unknown };
    if (!res.ok) {
      const detailText = Array.isArray(data.details) ? `：${data.details.slice(0, 3).map(String).join('；')}` : '';
      throw new Error(`${data.error ?? '操作失败'}${detailText}`);
    }
    return data;
  }

  async function copySystem() {
    if (!loggedIn) {
      router.push(`/login?next=/systems/${detail.slug}`);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiJson<{ id: number; slug: string }>('/api/systems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseSystemId: detail.id, name: `${detail.name} 副本` }),
      });
      router.push(`/systems/${created.slug}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveInfo() {
    setBusy(true);
    setModalError(null);
    try {
      await apiJson(`/api/systems/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: infoName.trim(), description: infoDesc, isPublic: detail.isBuiltin ? undefined : infoPublic }),
      });
      setInfoOpen(false);
      setNotice('体系信息已保存');
      router.refresh();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveJson() {
    setBusy(true);
    setModalError(null);
    try {
      let parsed: unknown;
      try {
        parsed = yaml ? importYaml(jsonText) : JSON.parse(jsonText);
      } catch (e) {
        throw new Error(`${yaml ? 'YAML' : 'JSON'} 解析失败：${e instanceof Error ? e.message : String(e)}`);
      }
      await apiJson(`/api/systems/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definition: parsed, expectedVersion: detail.version }),
      });
      setJsonOpen(false);
      setNotice('规则定义已保存并通过校验，新版本已生效');
      router.refresh();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function setJsonFormat(nextYaml: boolean) {
    if (nextYaml === yaml) return;
    setModalError(null);
    try {
      if (nextYaml) setJsonText(exportYaml(JSON.parse(jsonText)));
      else setJsonText(JSON.stringify(importYaml(jsonText), null, 2));
      setYaml(nextYaml);
    } catch (e) {
      setModalError(`无法转换为 ${nextYaml ? 'YAML' : 'JSON'}：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function toggleConvention(id: string) {
    if (!detail.canEdit || busy) return;
    const current = doc.conventions?.[id];
    if (!current) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const nextDoc: SystemDoc = {
        ...doc,
        conventions: {
          ...(doc.conventions ?? {}),
          [id]: { ...current, enabled: !current.enabled },
        },
      };
      await apiJson(`/api/systems/${detail.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definition: nextDoc, expectedVersion: detail.version }),
      });
      setNotice(`约定叫「${current.name}」已${current.enabled ? '停用' : '启用'}（已保存为新版本 v${detail.version + 1}）`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeSystem() {
    if (typeof window !== 'undefined' && !window.confirm(`确定删除「${detail.name}」？删除后不可恢复。`)) return;
    setBusy(true);
    setModalError(null);
    try {
      await apiJson(`/api/systems/${detail.id}`, { method: 'DELETE' });
      router.push('/systems');
    } catch (e) {
      setModalError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const validation = useMemo(() => validateSystem(doc), [doc]);
  const guideSteps: Array<{ label: string; hint: string; stateId: string }> = [
    { label: '1. 开叫', hint: '第一声叫什么：1♣/1♦/1♥/1♠/1NT/2♣/弱二/阻击/PASS', stateId: 'st_opening' },
    { label: '2. 1NT 应叫', hint: '1NT 开叫后的体系约定：Stayman、转移叫、定量邀请', stateId: 'st_1nt_response' },
    { label: '3. 一阶高花应叫', hint: '1♥/1♠ 开叫后应叫人怎么叫：加叫、1NT 逼叫、2/1、Splinter、Jacoby 2NT', stateId: 'resp_1h' },
    { label: '4. 开叫人再叫', hint: '1♣/1♦ 开叫、一阶应叫后开叫人再叫：1NT/2m/加叫/逆叫/跳叫', stateId: 'rebid_1c_1m' },
    { label: '5. 1m-1M-1NT 续叫', hint: '1m-1M-1NT 后应叫人：2M 止叫、3M 邀请、4M 进局、2NT/3NT、双路重询（启用时）', stateId: 'checkback_1nt' },
    { label: '6. 争叫与负加倍', hint: '对方争叫后的应叫：负加倍、新花、1NT、加叫', stateId: 'comp_1c_1h' },
    { label: '7. Stayman 续叫', hint: '1NT-2♣-2♥/2♠ 后的 4NT 关键张问叫 / 定量', stateId: 'stayman_after_2h_2s' },
    { label: '8. 4NT 问叫与答叫', hint: '同伴 4NT 问关键张/问 A 后按约定将牌答叫（RKCB 1430 或 Blackwood）', stateId: 'gen_keycard_reply' },
  ];
  const currentGuide = guideSteps[guideStep]!;
  const rules = selected
    ? [...visibleRules(selected.state, doc.conventions ?? {})].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    : [];
  const q = ruleQuery.trim().toLowerCase();
  const filteredRules = q
    ? rules.filter((r) => `${r.id} ${r.call} ${r.explain ?? ''} ${r.convention ?? ''} ${r.alert?.text ?? ''}`.toLowerCase().includes(q))
    : rules;
  const allRulesExpanded = filteredRules.length > 0 && filteredRules.every((r) => expandedRules.has(r.id));
  const toggleAllRules = () => {
    if (allRulesExpanded) setExpandedRules(new Set());
    else setExpandedRules(new Set(filteredRules.map((r) => r.id)));
  };
  const toggleRule = (id: string) => {
    setExpandedRules((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const shownConventions = conventions.filter(([, c]) => (convFilter === 'all' ? true : convFilter === 'on' ? c.enabled : !c.enabled));
  const ruleCountOf = (id: string) => catalog.find((item) => item.id === id)?.rules.length ?? 0;
  const guideState = (() => {
    for (const tree of trees) {
      const state = tree.states.find((item) => item.id === currentGuide.stateId);
      if (state) return state;
    }
    for (const [, tpl] of sharedEntries) {
      const state = tpl.states.find((item) => item.id === currentGuide.stateId);
      if (state) return state;
    }
    return null;
  })();
  const guideRules = guideState ? [...visibleRules(guideState, doc.conventions ?? {})].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)) : [];

  return (
    <div className="space-y-5">
      <div data-testid="system-page-header">
        <Link href="/systems" className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-primary">
          <ArrowLeft size={13} /> 返回体系库
        </Link>
        <div className="mt-2.5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{detail.name}</h1>
              {detail.isBuiltin ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 px-2 py-0.5 text-xs font-medium text-emerald-700"><ShieldCheck size={12} /> 预置</span>
              ) : detail.isPublic ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-600/10 px-2 py-0.5 text-xs font-medium text-sky-700"><Globe size={12} /> 公开</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-600/10 px-2 py-0.5 text-xs font-medium text-amber-700"><Lock size={12} /> 私有</span>
              )}
              <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-xs text-ink-2">v{detail.version}</span>
            </div>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-2">{detail.description || '暂无说明'}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
              <span>{detail.stateCount} 个状态</span><span aria-hidden="true">·</span>
              <span>{detail.ruleCount} 条规则</span><span aria-hidden="true">·</span>
              <span>{enabledConventions.length}/{conventions.length} 项约定启用</span>
              <span aria-hidden="true">·</span>
              <span>更新于 {detail.updatedAt.slice(0, 10)}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:max-w-md lg:justify-end">
            <button type="button" className="btn btn-primary btn-sm min-h-9" onClick={copySystem} disabled={busy}>
              <Copy size={14} /> 复制为我的体系
            </button>
            <Link href="/practice" className="btn btn-surface btn-sm min-h-9"><PlayCircle size={14} /> 去练习场</Link>
            <button type="button" data-testid="system-guide-open" className="btn btn-surface btn-sm min-h-9" onClick={() => setGuideOpen(true)}>
              <BookOpen size={14} /> 学习模式
            </button>
            {detail.canEdit && (
              <>
                <button
                  type="button"
                  className="btn btn-surface btn-sm min-h-9"
                  onClick={() => {
                    setInfoName(detail.name);
                    setInfoDesc(detail.description);
                    setInfoPublic(detail.isPublic);
                    setModalError(null);
                    setInfoOpen(true);
                  }}
                >
                  <Pencil size={13} /> 编辑信息
                </button>
                <button
                  type="button"
                  data-testid="system-json-edit-btn"
                  className="btn btn-surface btn-sm min-h-9"
                  onClick={() => {
                    setYaml(false);
                    setJsonText(JSON.stringify(doc, null, 2));
                    setModalError(null);
                    setJsonOpen(true);
                  }}
                >
                  <Code2 size={13} /> 规则定义
                </button>
                {!detail.isBuiltin && (
                  <button type="button" className="btn btn-ghost btn-sm min-h-9 text-red-600" onClick={removeSystem} disabled={busy}>
                    <Trash2 size={13} /> 删除
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {notice && <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{notice}</div>}
      {error && <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}

      <section className="rounded-2xl border border-line bg-surface px-4 py-2.5" data-testid="validation-panel">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink-2"><ShieldCheck size={14} className="text-primary" /> 体系校验</span>
          <span
            data-testid="validation-status"
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${validation.ok ? 'bg-emerald-500/10 text-emerald-700' : 'bg-red-500/10 text-red-600'}`}
          >
            {validation.ok ? '通过 · 0 错误' : `${validation.errors.length} 个错误`} · {validation.warnings.length} 个警告
          </span>
          <span data-testid="system-review" className={`text-xs ${reviewIssues.length === 0 ? 'text-emerald-700' : 'text-amber-800'}`}>
            {reviewIssues.length === 0 ? '体系审阅：当前启用路径没有发现缺口' : `体系审阅：发现 ${reviewIssues.length} 个问题`}
          </span>
          <span className="hidden text-[11px] text-ink-3 xl:inline">状态 {validation.stats.states} · 规则 {validation.stats.rules} · 约定 {validation.stats.conventions} · 共享模板 {validation.stats.templates}</span>
          <button type="button" data-testid="validation-toggle" className="btn btn-ghost btn-sm ml-auto h-7 min-h-0 px-2 text-xs" onClick={() => setValidationOpen((v) => !v)}>
            {validationOpen ? '收起详情' : '查看校验详情'}
          </button>
        </div>
        {reviewIssues.length > 0 && (
          <ul className="mt-2 space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-800">
            {reviewIssues.map((issue) => <li key={issue.text}>{issue.text}</li>)}
          </ul>
        )}
        {validationOpen && (
          <div className="mt-2 space-y-1.5" data-testid="validation-details">
            {validation.errors.length === 0 && validation.warnings.length === 0 && (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2 text-xs text-emerald-700">全部检查通过，没有错误或警告。</div>
            )}
            {validation.errors.map((issue, i) => (
              <div key={`e${i}`} className="rounded-lg border border-red-500/25 bg-red-500/5 px-2.5 py-1.5 text-[11.5px] text-red-700">
                <span className="font-mono text-[10px] font-semibold">{issue.code}</span>
                <span className="mx-1.5 text-ink-3">{issue.path}</span>
                {issue.message}
              </div>
            ))}
            {validation.warnings.slice(0, 50).map((issue, i) => (
              <div key={`w${i}`} className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-1.5 text-[11.5px] text-amber-800">
                <span className="font-mono text-[10px] font-semibold">{issue.code}</span>
                <span className="mx-1.5 text-ink-3">{issue.path}</span>
                {issue.message}
              </div>
            ))}
            {validation.warnings.length > 0 && (
              <p className="text-[11px] text-ink-3">警告不会阻止叫牌。常见原因是某个局面被多条叫牌路径共用，pattern 里写了「或」。</p>
            )}
            {validation.warnings.length > 50 && <div className="text-[11px] text-ink-3">其余 {validation.warnings.length - 50} 条警告已省略</div>}
          </div>
        )}
      </section>

      {guideOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={() => setGuideOpen(false)}>
          <section
            className="max-h-[88vh] w-full max-w-[min(42rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl"
            data-testid="system-guide"
            role="dialog"
            aria-label="学习模式"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="eyebrow flex items-center gap-1.5"><BookOpen size={12} /> 学习模式（体系导览）</div>
                <p className="mt-1 text-xs text-ink-2">按叫牌流程一步步了解体系：{currentGuide.hint}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-surface btn-sm" onClick={() => setGuideStep((i) => Math.max(0, i - 1))} disabled={guideStep === 0}>上一步</button>
                <span className="text-xs tabular-nums text-ink-2">{guideStep + 1}/{guideSteps.length}</span>
                <button type="button" className="btn btn-surface btn-sm" onClick={() => setGuideStep((i) => Math.min(guideSteps.length - 1, i + 1))} disabled={guideStep === guideSteps.length - 1}>下一步</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGuideOpen(false)} aria-label="关闭学习模式"><X size={14} /></button>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {guideSteps.map((st, i) => (
                <button
                  key={st.stateId}
                  type="button"
                  data-testid={`guide-step-${i}`}
                  onClick={() => {
                    setGuideStep(i);
                    inspectState(st.stateId);
                  }}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition ${i === guideStep ? 'border-primary/60 bg-primary text-primary-ink shadow-sm' : 'border-line bg-surface text-ink-2 hover:border-primary/30'}`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            {currentGuide && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface/70 px-3 py-2">
                <div className="text-xs text-ink-2">
                  <span className="font-medium text-ink">{currentGuide.label}：</span>{currentGuide.hint}
                </div>
                <button
                  type="button"
                  data-testid="guide-open-rules"
                  className="btn btn-primary btn-sm"
                  onClick={() => inspectState(currentGuide.stateId)}
                >
                  查看该状态规则
                </button>
              </div>
            )}
            {guideState && (
              <div className="mt-3 space-y-2" data-testid="guide-state-rules">
                <div className="text-xs text-ink-2">
                  <code className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono">{guideState.pattern}</code>
                  <span className="ml-2">{guideRules.length} 条当前启用规则</span>
                </div>
                {guideRules.map((rule) => (
                  <div key={rule.id} className="rounded-xl border border-line bg-surface-2/50 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-ink">{rule.call ?? '按条件叫'}</span>
                      {rule.convention && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{doc.conventions[rule.convention]?.name ?? rule.convention}</span>}
                    </div>
                    <p className="mt-1 text-[12px] text-ink-2">{rule.explain || rule.id}</p>
                    {(rule.children ?? []).length > 0 && (
                      <p className="mt-1 text-[11px] text-ink-3">后续：{(rule.children ?? []).join('、')}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <div className="sticky top-[66px] z-30 -mx-1 flex items-center justify-between gap-2 border-b border-line/70 bg-bg/95 px-1 py-2 backdrop-blur">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="体系内容">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rules'}
            data-testid="system-tab-rules"
            onClick={() => setTab('rules')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${tab === 'rules' ? 'bg-primary text-white shadow-sm' : 'text-ink-2 hover:bg-surface-2'}`}
          >
            <Network size={14} /> 规则森林
            <span className={`text-xs ${tab === 'rules' ? 'text-white/75' : 'text-ink-3'}`}>{detail.stateCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'conventions'}
            data-testid="system-tab-conventions"
            onClick={() => setTab('conventions')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${tab === 'conventions' ? 'bg-primary text-white shadow-sm' : 'text-ink-2 hover:bg-surface-2'}`}
          >
            <Sparkles size={14} /> 约定叫开关
            <span className={`text-xs ${tab === 'conventions' ? 'text-white/75' : 'text-ink-3'}`}>{enabledConventions.length}/{conventions.length}</span>
          </button>
        </div>
        <span className="hidden text-xs text-ink-3 sm:block">
          {tab === 'rules' ? '先选局面，再看这一口的规则' : detail.canEdit ? '开关即时保存为新版本' : '只读 · 复制后可切换'}
        </span>
      </div>

      {tab === 'rules' && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface px-4 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-xs text-ink-2">
                <Network size={14} className="shrink-0 text-primary" />
                <span className="font-medium text-ink">叫牌路径图</span>
                <span className="hidden truncate text-ink-3 sm:inline">只显示当前局面的来路和去路；展开后点节点可切换局面</span>
              </div>
              <button
                type="button"
                data-testid="forest-graph-toggle"
                className="btn btn-surface btn-sm min-h-8"
                onClick={() => setGraphOpen((v) => !v)}
                aria-expanded={graphOpen}
              >
                {graphOpen ? '收起图' : '展开图'}
              </button>
            </div>
            {graphOpen && (
              <div className="mt-2 overflow-x-auto pb-1" data-testid="forest-graph-wrap">
                <RuleForestGraph
                  doc={doc}
                  selection={selection}
                  onSelect={(sel) => {
                    setSelection(sel);
                    setRuleQuery('');
                  }}
                />
              </div>
            )}
          </section>

          <div className="rounded-2xl border border-line bg-surface p-3 lg:hidden">
            <label className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink"><GitBranch size={14} className="text-primary" /> 选择局面</span>
              <select
                data-testid="state-select-mobile"
                className="ml-auto min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1.5 text-xs"
                value={selection.kind === 'state' ? `${selection.treeId}|${selection.stateId}` : `@${selection.templateId}|${selection.stateId}`}
                onChange={(e) => {
                  const [left, stateId] = e.target.value.split('|');
                  if (!stateId) return;
                  if (left!.startsWith('@')) setSelection({ kind: 'template', templateId: left!.slice(1), stateId });
                  else setSelection({ kind: 'state', treeId: left!, stateId });
                  setRuleQuery('');
                }}
              >
                {trees.map((tree) => (
                  <optgroup key={tree.id} label={tree.title || tree.id}>
                    {collectStateOrder(tree.states).filter(({ state }) => stateVisible(state, doc.conventions ?? {})).map(({ state }) => (
                      <option key={state.id} value={`${tree.id}|${state.id}`}>
                        {state.pattern}{state.description ? ` · ${state.description.slice(0, 16)}` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {sharedEntries.map(([templateId, tpl]) => (
                  <optgroup key={templateId} label={`共享子树 · ${tpl.title || templateId}`}>
                    {tpl.states.filter((state) => stateVisible(state, doc.conventions ?? {})).map((state) => (
                      <option key={state.id} value={`@${templateId}|${state.id}`}>
                        {state.pattern}{state.description ? ` · ${state.description.slice(0, 16)}` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>

          <div id="rules" className="grid min-w-0 scroll-mt-32 gap-4 lg:grid-cols-12">
            {/* 局面列表（桌面常驻，移动端用上方下拉选择） */}
            <aside className="hidden min-w-0 lg:col-span-4 lg:block xl:col-span-3">
              <div className="min-w-0 rounded-2xl border border-line bg-surface p-3 lg:sticky lg:top-[128px] lg:max-h-[calc(100vh-144px)] lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-medium"><GitBranch size={14} className="text-primary" /> 局面列表</div>
                  <span className="text-[11px] text-ink-3">按叫牌阶段分组</span>
                </div>
                <div className="relative mt-2">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
                  <input
                    data-testid="state-search"
                    className="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-7 text-xs"
                    placeholder="搜索局面、叫品或规则，如 1NT / Stayman"
                    value={stateQuery}
                    onChange={(e) => setStateQuery(e.target.value)}
                  />
                  {stateQuery && (
                    <button
                      type="button"
                      aria-label="清空局面搜索"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
                      onClick={() => setStateQuery('')}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
                {stateQuery.trim() && (
                  <div className="mt-1.5 text-[11px] text-ink-3">匹配「{stateQuery.trim()}」的局面</div>
                )}

                <div className="mt-3 space-y-3">
                  {trees.map((tree, treeIdx) => {
                    const ordered = collectStateOrder(tree.states);
                    return (
                      <div key={tree.id}>
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-2">
                          <Layers size={12} /> {tree.title || tree.id}
                          <span className="font-normal normal-case text-ink-3">· {tree.states.length} 状态</span>
                        </div>
                        {tree.description && <p className="mt-0.5 text-[11px] text-ink-3">{tree.description}</p>}
                        <div className="mt-2 space-y-2.5">
                          {AUCTION_PHASES.map((phase) => {
                            const items = ordered.filter(({ state }) => {
                              if (!stateVisible(state, doc.conventions ?? {})) return false;
                              if (classifyAuctionPhase(state.pattern) !== phase.id) return false;
                              const q = stateQuery.trim().toLowerCase();
                              if (!q) return true;
                              return matchesState(state, q);
                            });
                            if (items.length === 0) return null;
                            return (
                              <div key={phase.id} data-testid={`state-phase-${tree.id}-${phase.id}`}>
                                <div className="mb-1 text-[10.5px] font-medium text-ink-3">{phase.label} · {items.length}</div>
                                <div className="space-y-1">
                                  {items.map(({ state }) => {
                                    const active = selection.kind === 'state' && selection.treeId === tree.id && selection.stateId === state.id;
                                    return (
                                      <button
                                        key={state.id}
                                        type="button"
                                        data-testid={`state-node-${tree.id}-${state.id}`}
                                        title={state.id}
                                        onClick={() => { setSelection({ kind: 'state', treeId: tree.id, stateId: state.id }); setRuleQuery(''); }}
                                        className={`w-full min-w-0 rounded-lg border px-2.5 py-1.5 text-left transition ${
                                          active ? 'border-primary/60 bg-primary/10 shadow-sm' : 'border-line bg-surface-2/50 hover:border-primary/30 hover:bg-surface-2'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className={`truncate font-mono text-[12px] font-semibold ${active ? 'text-primary' : 'text-ink'}`}>{state.pattern}</span>
                                          <span className="flex shrink-0 items-center gap-1">
                                            {validation.warnings.some(w => w.stateId === state.id) && <AlertTriangle size={12} className="text-amber-600" />}
                                            <span className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-2">{state.rules.length}</span>
                                          </span>
                                        </div>
                                        <div className="mt-0.5 truncate text-[11px] text-ink-3">{state.description || state.id}</div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {sharedEntries.map(([templateId, tpl]) => (
                    <div key={templateId}>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-2">
                        <GitBranch size={12} /> 共享子树 · {tpl.title || templateId}
                        <span className="font-normal normal-case text-ink-3">@{templateId}</span>
                      </div>
                      <div className="mt-2 space-y-1">
                        {tpl.states.filter((state) => {
                          if (!stateVisible(state, doc.conventions ?? {})) return false;
                          const q = stateQuery.trim().toLowerCase();
                          if (!q) return true;
                          return matchesState(state, q);
                        }).map((state) => {
                          const active = selection.kind === 'template' && selection.templateId === templateId && selection.stateId === state.id;
                          return (
                            <button
                              key={state.id}
                              type="button"
                              data-testid={`state-node-template-${templateId}-${state.id}`}
                              title={state.id}
                              onClick={() => { setSelection({ kind: 'template', templateId, stateId: state.id }); setRuleQuery(''); }}
                              className={`w-full min-w-0 rounded-lg border px-2.5 py-1.5 text-left transition ${
                                active ? 'border-primary/60 bg-primary/10 shadow-sm' : 'border-dashed border-line bg-surface-2/40 hover:border-primary/30 hover:bg-surface-2'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className={`truncate font-mono text-[12px] font-semibold ${active ? 'text-primary' : 'text-ink'}`}>{state.pattern}</span>
                                <span className="shrink-0 rounded-full border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-2">{state.rules.length}</span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-ink-3">{state.description || state.id}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </aside>

            {/* 当前局面的规则 */}
            <div className="min-w-0 space-y-3 lg:col-span-8 xl:col-span-9">
              {selected ? (
                <>
                  <section className="rounded-2xl border border-line bg-surface p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="rounded-lg border border-line bg-surface-2 px-2.5 py-1 font-mono text-sm font-semibold text-ink">{selected.state.pattern}</code>
                          {selected.state.coverage === 'exhaustive' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700"><CheckCircle2 size={12} /> 穷尽覆盖</span>
                          ) : (
                            <span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[11px] text-slate-600">部分覆盖</span>
                          )}
                          <span className="text-xs text-ink-3">{rules.length} 条规则</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-ink-3">
                          <span>{selected.treeTitle}</span>
                          <ChevronRight size={11} />
                          <code className="font-mono">{selected.state.id}</code>
                        </div>
                        {selected.state.description && <p className="mt-1.5 text-sm text-ink-2">{selected.state.description}</p>}
                      </div>
                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <div className="relative min-w-0 flex-1 sm:w-52">
                          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
                          <input
                            data-testid="rules-search"
                            className="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-8 pr-2 text-xs"
                            placeholder="搜索当前局面的规则"
                            value={ruleQuery}
                            onChange={(e) => setRuleQuery(e.target.value)}
                          />
                        </div>
                        {detail.canEdit && (
                          <button className="btn btn-primary btn-sm min-h-8" disabled={busy}
                            onClick={() => setEditing({ state: selected.state, rule: null, doc, version: detail.version })}>＋ 新增规则</button>
                        )}
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-line/60 pt-2 text-[11px] text-ink-3">
                      <span>
                        按优先级从高到低
                        {q ? ` · 显示 ${filteredRules.length}/${rules.length} 条` : ''}
                        {filteredRules.length > 0 ? ' · 点行展开手牌要求与后续' : ''}
                      </span>
                      {filteredRules.length > 0 && (
                        <button type="button" className="font-medium text-primary hover:underline" onClick={toggleAllRules}>
                          {allRulesExpanded ? '收起全部' : '展开全部'}
                        </button>
                      )}
                    </div>
                  </section>

                  {filteredRules.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm text-ink-2">
                      {q ? <>没有匹配「{ruleQuery}」的规则。</> : '该状态暂无规则。'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredRules.map((rule) => (
                        <RuleCard
                          key={rule.id}
                          rule={rule}
                          doc={doc}
                          onJump={jumpToRef}
                          expanded={expandedRules.has(rule.id)}
                          onToggleExpand={() => toggleRule(rule.id)}
                          onEdit={detail.canEdit && !busy ? () => setEditing({ state: selected.state, rule, doc, version: detail.version }) : undefined}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm text-ink-2">该体系暂无可预览的状态。</div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'conventions' && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="eyebrow flex items-center gap-1.5"><Sparkles size={12} /> 约定叫开关</div>
              <p className="mt-1 text-xs text-ink-2">
                {conventions.length} 项约定叫，{enabledConventions.length} 项启用。{detail.canEdit ? '点击开关立即保存为新版本；点卡片查看定义、规则与后续。' : '只读，复制为我的体系后可切换；点卡片查看定义、规则与后续。'}
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-line bg-surface-2 p-0.5 text-xs" role="group" aria-label="筛选约定叫">
              {([['all', `全部 ${conventions.length}`], ['on', `已启用 ${enabledConventions.length}`], ['off', `已停用 ${conventions.length - enabledConventions.length}`]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setConvFilter(key)}
                  className={`rounded-md px-2.5 py-1 transition ${convFilter === key ? 'bg-surface text-ink shadow-sm font-medium' : 'text-ink-2 hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {reviewIssues.length > 0 && (
            <ul className="mt-2 space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-800">
              {reviewIssues.map((issue) => <li key={issue.text}>{issue.text}</li>)}
            </ul>
          )}
          {conventions.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-2">这套体系还没有声明约定叫。</p>
          )}
          <div className="mt-3 grid gap-2.5 md:grid-cols-2">
            {shownConventions.map(([id, c]) => (
              <div
                key={id}
                data-testid={`convention-row-${id}`}
                className={`min-w-0 rounded-2xl border p-3 transition ${
                  c.enabled ? 'border-emerald-600/25 bg-emerald-500/[0.04]' : 'border-line bg-surface-2/30'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    data-testid={`convention-detail-${id}`}
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setConventionOpen(id)}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-sm font-semibold ${c.enabled ? 'text-ink' : 'text-ink-2'}`}>{c.name}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${c.enabled ? 'bg-emerald-600/10 text-emerald-700' : 'bg-slate-500/10 text-slate-500'}`}>
                        {c.enabled ? '已启用' : '已停用'}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-2" title={c.description || c.name}>{c.description || '—'}</p>
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-primary">
                      {ruleCountOf(id)} 条规则 · 查看定义与后续 <ArrowRight size={11} />
                    </span>
                  </button>
                  <Switch
                    checked={c.enabled}
                    onChange={() => void toggleConvention(id)}
                    label={`切换约定叫 ${c.name}`}
                    disabled={!detail.canEdit || busy}
                    title={detail.canEdit ? `点击${c.enabled ? '停用' : '启用'}（保存为新版本）` : '仅所有者/管理员可切换；复制为我的体系后可修改'}
                    testId={`convention-toggle-${id}`}
                  />
                </div>
              </div>
            ))}
          </div>
          {conventions.length > 0 && shownConventions.length === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-2">这个筛选下没有约定叫。</p>
          )}
        </section>
      )}

      {editing && detail.canEdit && <RuleEditor doc={editing.doc} original={editing.rule} state={editing.state}
        close={() => setEditing(null)} save={async definition => {
          const result = await apiJson<{ version: number }>(`/api/systems/${detail.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ definition, expectedVersion: editing.version }),
          });
          setRuleQuery('');
          setNotice(`规则已保存为 v${result.version}，新练习已生效`);
          router.refresh();
        }} />}
      {/* Info dialog */}
      {openConvention && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={() => setConventionOpen(null)}>
          <section
            className="max-h-[88vh] w-full max-w-[min(42rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl"
            data-testid="convention-detail"
            role="dialog"
            aria-label="约定叫定义"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="eyebrow">{openConvention.enabled ? '已启用' : '已关闭'}</div>
                <h2 className="mt-1 text-lg font-medium">{openConvention.name}</h2>
                <p className="mt-1 text-sm text-ink-2">{openConvention.description}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="关闭" onClick={() => setConventionOpen(null)}><X size={16} /></button>
            </div>
            <div className="mt-3">
              <div className="text-xs font-medium text-ink">规则</div>
              {openConvention.rules.length === 0 ? (
                <p className="mt-1 text-xs text-ink-3">这条约定叫目前没有单独挂名的规则，含义写在相关局面说明里。</p>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  {openConvention.rules.map((rule) => (
                    <button
                      key={rule.ruleId}
                      type="button"
                      className="w-full rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-left"
                      onClick={() => { inspectState(rule.stateId); setConventionOpen(null); }}
                    >
                      <div className="text-xs font-medium text-ink">{rule.call ?? '按条件叫'} · {rule.pattern}</div>
                      <p className="mt-0.5 text-[12px] text-ink-2">{rule.explain || rule.ruleId}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3">
              <div className="text-xs font-medium text-ink">后续</div>
              {openConvention.followUps.length === 0 ? (
                <p className="mt-1 text-xs text-ink-3">没有单独的后续局面。</p>
              ) : (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {openConvention.followUps.map((state) => (
                    <button
                      key={state.id}
                      type="button"
                      className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-ink-2"
                      onClick={() => { inspectState(state.id); setConventionOpen(null); }}
                    >
                      {state.pattern}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {infoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && setInfoOpen(false)}>
          <div role="dialog" aria-label="编辑体系信息" className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">编辑体系信息</h2>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="关闭" onClick={() => setInfoOpen(false)} disabled={busy}><X size={16} /></button>
            </div>
            <div className="mt-3 space-y-3">
              <label className="block text-sm">
                <span className="text-ink-2">名称</span>
                <input data-testid="system-info-name" className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={infoName} maxLength={60} onChange={(e) => setInfoName(e.target.value)} />
              </label>
              <label className="block text-sm">
                <span className="text-ink-2">说明</span>
                <textarea className="mt-1 min-h-[4.5rem] w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" maxLength={500} value={infoDesc} onChange={(e) => setInfoDesc(e.target.value)} />
              </label>
              {!detail.isBuiltin && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm">
                  <span>
                    <span className="block font-medium">公开到体系库</span>
                    <span className="text-xs text-ink-2">所有人可查看与复制；关闭后仅自己可见</span>
                  </span>
                  <Switch
                    checked={infoPublic}
                    onChange={() => setInfoPublic((v) => !v)}
                    label="公开到体系库"
                    testId="system-info-public"
                    disabled={busy}
                  />
                </div>
              )}
              {modalError && infoOpen && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{modalError}</div>}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn btn-surface btn-sm" onClick={() => setInfoOpen(false)} disabled={busy}>取消</button>
              <button type="button" data-testid="system-info-save" className="btn btn-primary btn-sm" onClick={saveInfo} disabled={busy || !infoName.trim()}>
                {busy ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JSON dialog */}
      {jsonOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && setJsonOpen(false)}>
          <div role="dialog" aria-label="规则定义 JSON" className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-line bg-surface p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-medium">规则定义</h2>
                  <div className="flex items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5 text-xs" role="group" aria-label="规则定义格式">
                    <button
                      type="button"
                      className={`rounded-md px-2 py-0.5 transition ${!yaml ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`}
                      onClick={() => setJsonFormat(false)}
                    >JSON</button>
                    <button
                      type="button"
                      className={`rounded-md px-2 py-0.5 transition ${yaml ? 'bg-surface font-medium text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`}
                      onClick={() => setJsonFormat(true)}
                    >YAML</button>
                  </div>
                  {yaml && (
                    <button type="button" className="text-xs text-primary hover:underline" onClick={() => {
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(new Blob([jsonText], { type: 'text/yaml' }));
                      a.download = `${detail.slug}.yaml`; a.click(); URL.revokeObjectURL(a.href);
                    }}>导出 .yaml</button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-2">保存时会跑静态校验（结构 / 冲突 / Alert / 悬空引用），通过后版本号 +1；保存前请先备份。</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="关闭" onClick={() => setJsonOpen(false)} disabled={busy}><X size={16} /></button>
            </div>
            <textarea
              data-testid="system-json-textarea"
              spellCheck={false}
              className="mt-3 min-h-[45vh] flex-1 rounded-xl border border-line bg-surface-2 p-3 font-mono text-xs leading-relaxed"
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />
            {modalError && jsonOpen && <div className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{modalError}</div>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn btn-surface btn-sm" onClick={() => setJsonOpen(false)} disabled={busy}>取消</button>
              <button type="button" data-testid="system-json-save" className="btn btn-primary btn-sm" onClick={saveJson} disabled={busy}>
                <Save size={14} /> {busy ? '校验并保存…' : '校验并保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function matchesState(state: SysState, q: string) {
  return `${state.id} ${state.pattern} ${state.description ?? ''}`.toLowerCase().includes(q)
    || state.rules.some(r => `${r.id} ${r.explain ?? ''}`.toLowerCase().includes(q));
}

function RuleCard({ rule, doc, onJump, onEdit, expanded, onToggleExpand }: {
  rule: SysRule; doc: SystemDoc; onJump: (ref: string) => void; onEdit?: () => void;
  expanded: boolean; onToggleExpand: () => void;
}) {
  const priority = rule.priority ?? 0;
  const alert = rule.alert?.required;
  const convention = rule.convention ? doc.conventions?.[rule.convention] : undefined;
  const facts = factChips(rule.when);
  const requires = describeC(rule.requires, doc);
  const shows = describeC(rule.shows, doc);
  const denies = (rule.denies ?? [])
    .map((d) => d.text || describeC(d.constraint, doc) || (d.constraint ? '（约束）' : null))
    .filter((v): v is string => Boolean(v));
  const est = rule.establishes;
  const estChips: string[] = [];
  if (est?.forcing && est.forcing !== 'none') estChips.push(est.forcing === 'game' ? '逼叫到局' : '一轮逼叫');
  if (est?.gameForce) estChips.push('进局逼叫');
  if (est?.agreedSuit) estChips.push(`约定将牌：${est.agreedSuit === 'bid' ? '叫品花色' : SUIT_SYM[est.agreedSuit] ?? est.agreedSuit}`);
  if (est?.asking) estChips.push(`问叫：${est.asking}${est.answers ? `（答 ${est.answers}）` : ''}`);
  const kids = rule.children ?? [];

  return (
    <article
      data-testid={`rule-${rule.id}`}
      className={`rounded-xl border bg-surface transition ${alert ? 'border-rose-500/30' : 'border-line'} ${expanded ? 'shadow-sm' : 'hover:border-primary/35'}`}
    >
      <div
        className={`flex cursor-pointer items-start gap-3 p-3 ${expanded ? 'pb-2' : ''}`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          onToggleExpand();
        }}
      >
        <span className={`mt-0.5 inline-flex min-w-[3.1rem] items-center justify-center rounded-lg border px-2 py-1 text-sm font-semibold ${callTone(rule.call ?? '')}`}>
          {rule.call ? callLabel(rule.call) : `动作:${rule.action?.kind ?? ''}`}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-medium leading-snug text-ink">{rule.explain || '（无说明）'}</span>
            {alert && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                <AlertTriangle size={11} /> Alert
              </span>
            )}
            {convention && (
              <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-700">{convention.name}</span>
            )}
            {rule.derivedDenies && rule.derivedDenies !== 'off' && (
              <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">派生 denies：{rule.derivedDenies === 'strong' ? '强' : '软'}</span>
            )}
          </div>
          {alert && rule.alert?.text && (
            <div className="mt-1.5 rounded-md border border-rose-500/20 bg-rose-500/5 px-2 py-1 text-[11.5px] leading-snug text-rose-700">
              Alert 说明：{rule.alert.text}
            </div>
          )}
          {kids.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
              <span className="text-[10px] text-ink-3">后续</span>
              {kids.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onJump(k)}
                  className="inline-flex items-center gap-0.5 rounded-full border border-primary/25 bg-primary/5 px-2 py-0.5 font-mono text-[10.5px] text-primary hover:bg-primary/10"
                >
                  {k}
                  <ArrowRight size={10} />
                </button>
              ))}
            </div>
          )}
          {expanded && (
            <div className="mt-2 grid gap-x-5 gap-y-2 border-t border-line/70 pt-2 text-xs sm:grid-cols-2">
              {facts.length > 0 && (
                <Chunk title="触发事实 when">
                  <div className="flex flex-wrap gap-1">
                    {facts.map((f) => <Chip key={f}>{f}</Chip>)}
                  </div>
                </Chunk>
              )}
              {requires && (
                <Chunk title="手牌要求 requires">
                  <span className="text-ink">{requires}</span>
                </Chunk>
              )}
              {shows && (
                <Chunk title="叫品显示 shows">
                  <span className="text-ink">{shows}</span>
                </Chunk>
              )}
              {denies.length > 0 && (
                <Chunk title="否认 denies">
                  <div className="flex flex-wrap gap-1">
                    {denies.map((d) => <Chip key={d} tone="rose">{d}</Chip>)}
                  </div>
                </Chunk>
              )}
              {estChips.length > 0 && (
                <Chunk title="约定后果 establishes">
                  <div className="flex flex-wrap gap-1">
                    {estChips.map((e) => <Chip key={e} tone="indigo">{e}</Chip>)}
                  </div>
                </Chunk>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3 sm:col-span-2">
                <code className="font-mono">{rule.id}</code>
                <span className={`rounded-full border px-1.5 py-0.5 font-medium ${priorityTone(priority)}`}>优先级 p{priority}</span>
                {rule.convention && <span>约定：{convention?.name ?? rule.convention}（{rule.convention}）</span>}
              </div>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onEdit && (
            <button
              type="button"
              className="btn btn-surface btn-sm h-8 min-h-0 px-2.5 text-xs"
              data-testid={`edit-${rule.id}`}
              onClick={(e) => { e.stopPropagation(); onEdit(); }}
            >
              <Pencil size={12} /> 编辑
            </button>
          )}
          <button
            type="button"
            data-testid={`rule-toggle-${rule.id}`}
            aria-expanded={expanded}
            aria-label={expanded ? '收起规则详情' : '展开规则详情'}
            className="btn btn-ghost btn-sm h-8 min-h-0 w-8 px-0"
            onClick={(e) => { e.stopPropagation(); onToggleExpand(); }}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>
    </article>
  );
}

function Chunk({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-ink-3">{title}</div>
      {children}
    </div>
  );
}

function Chip({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'rose' | 'indigo' }) {
  const cls = tone === 'rose'
    ? 'border-rose-500/20 bg-rose-500/5 text-rose-700'
    : tone === 'indigo'
      ? 'border-indigo-500/20 bg-indigo-500/5 text-indigo-700'
      : 'border-line bg-surface text-ink-2';
  return <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] ${cls}`}>{children}</span>;
}
