'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Eye, EyeOff, PanelRight, SlidersHorizontal, Undo2, X } from 'lucide-react';
import {
  auctionState, dealToPbn, legalCalls, SEATS,
  type Call, type Contract, type Deal, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import { describe as describeConstraint } from '@hayato/bridge-constraints';
import { DealUnsatisfiableError, dealConstrained, type DealSpec } from '@hayato/bridge-deal';
import type { DDFilter } from '@hayato/bridge-deal/batch';
import { computeCallFacts, loadSystem, passBlockedByForce, type SystemDoc } from '@hayato/bridge-system';
import { DEFAULT_ENGINE_CONFIG, chooseBid, createSession, emptyKnowledge, type AuctionSession, type CallDecision, inferCallMeaning } from '@hayato/bridge-engine';
import { solveAllOpeningLeads, solveDd } from '@/lib/client/dd-client';
import { putCachedDd } from '@/lib/client/dd-cache';
import { buildDdJob } from '@/lib/client/use-board-dd';
import { BridgeTable } from '@/components/board/bridge-table';
import { DdPanel } from '@/components/board/dd-panel';
import PracticeAnalysis from './practice-analysis';
import { contractFromDdCell, type AssumedContract } from '@/lib/core/assumed-contract';
import type { DdResult } from '@/lib/core/types';
import { AuctionTable } from '@/components/board/auction-table';
import { SEAT_FULL_NAME } from '@/lib/core/cards';
import { SelectField } from '@/components/select-field';
import type { Board, Hands } from '@/lib/core/types';
import DealConditionEditor from './deal-condition-editor';
import {
  applyConditionPreset, buildDealConditions, buildDealScript, emptyDealConditions,
  type DealConditionsState, type PresetKey,
} from './deal-condition-model';

export interface SystemSummary {
  id: number;
  slug: string;
  name: string;
  description: string;
  isBuiltin: boolean;
  isPublic: boolean;
  version: number;
}

type Mode = 'no-opponent' | 'with-opponent';

interface ActiveConfig {
  mode: Mode;
  userSeat: Seat;
  dealer: Seat;
  vulnerability: Vulnerability;
  ns: { systemId: number; version: number };
  ew: { systemId: number; version: number } | null;
}

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const DENOM_ORDER = ['C', 'D', 'H', 'S', 'NT'] as const;
const SEAT_LABEL: Record<Seat, string> = { N: '北', E: '东', S: '南', W: '西' };
const VUL_OPTIONS: Array<{ value: Vulnerability; label: string }> = [
  { value: 'None', label: '双无 None' },
  { value: 'NS', label: '南北 NS' },
  { value: 'EW', label: '东西 EW' },
  { value: 'All', label: '双有 All' },
];
const MODE_LABEL: Record<string, string> = {
  hard: '硬匹配',
  soft: '软拟合',
  arbitrated: '模拟仲裁',
  semantic: '语义推断',
  fallback: 'fallback 兜底',
  undiscussed: '未讨论',
  user: '用户',
};
const MODE_TONE: Record<string, string> = {
  hard: 'border-emerald-600/25 bg-emerald-500/10 text-emerald-700',
  soft: 'border-sky-600/25 bg-sky-500/10 text-sky-700',
  arbitrated: 'border-indigo-600/25 bg-indigo-500/10 text-indigo-700',
  semantic: 'border-teal-600/25 bg-teal-500/10 text-teal-700',
  fallback: 'border-amber-600/25 bg-amber-500/10 text-amber-700',
  undiscussed: 'border-amber-600/25 bg-amber-500/10 text-amber-700',
  user: 'border-line bg-surface-2 text-ink-2',
};
const CANDIDATE_STATUS: Record<string, string> = {
  selected: '选中',
  excluded: '排除',
  'near-miss': '接近命中',
  'losing-arbitration': '仲裁落选',
};
const INPUT_CLS = 'w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-2 pr-8 text-sm';
const COMPACT_INPUT = 'input min-h-11 py-2 text-sm';

function vulLabel(v: Vulnerability): string {
  return v === 'None' ? '双无' : v === 'All' ? '双有' : v === 'NS' ? '南北' : '东西';
}

function callText(call: Call): string {
  if (call === 'P') return 'Pass';
  if (call === 'X') return 'X';
  if (call === 'XX') return 'XX';
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  return m ? `${m[1]}${m[2] === 'NT' ? 'NT' : SUIT_SYMBOL[m[2]!]}` : call;
}

function callTone(call: Call): string {
  if (call === 'X' || call === 'XX') return 'border-amber-500/30 bg-amber-500/10 text-amber-700';
  if (call === 'P') return 'border-line bg-surface-2 text-ink-2';
  if (/[HD]$/.test(call)) return 'border-red-500/25 bg-red-500/10 text-red-600';
  if (/NT$/.test(call)) return 'border-indigo-500/25 bg-indigo-500/10 text-indigo-700';
  return 'border-emerald-600/25 bg-emerald-600/10 text-emerald-700';
}

function establishesChips(est: CallDecision['establishes']): string[] {
  const out: string[] = [];
  if (est.forcing === 'game') out.push('逼叫到局');
  else if (est.forcing === 'one_round') out.push('一轮逼叫');
  if (est.gameForce) out.push('进局逼叫');
  if (est.agreedSuit) out.push(`约定将牌 ${SUIT_SYMBOL[est.agreedSuit]}`);
  if (est.asking) out.push(`问叫 ${est.asking.convention}`);
  return out;
}

export default function PracticeWorkbench({ systems, loggedIn }: { systems: SystemSummary[]; loggedIn: boolean }) {
  const builtin = systems.filter((s) => s.isBuiltin);
  const [mode, setMode] = useState<Mode>('no-opponent');
  const [userSeat, setUserSeat] = useState<Seat>('S');
  const [dealer, setDealer] = useState<Seat>('N');
  const [vulnerability, setVulnerability] = useState<Vulnerability>('None');
  const [nsSlug, setNsSlug] = useState(builtin[0]?.slug ?? systems[0]?.slug ?? '');
  const [ewSlug, setEwSlug] = useState(builtin[0]?.slug ?? systems[0]?.slug ?? '');
  const [conditions, setConditions] = useState<DealConditionsState>(() => emptyDealConditions());
  const [presetKey, setPresetKey] = useState<PresetKey>('random');
  const [seed, setSeed] = useState('');
  const [filter, setFilter] = useState('');
  const [dealInitial, setDealInitial] = useState('');
  const [dealDo, setDealDo] = useState('');
  const [dealFinal, setDealFinal] = useState('');
  const [useDD, setUseDD] = useState(false);
  const [ddFilter, setDdFilter] = useState<DDFilter>({ seat: 'S', denom: 'S', min: 10 });
  const [attempt, setAttempt] = useState(0);
  const pendingDeal = useRef<AbortController | null>(null);
  useEffect(() => () => pendingDeal.current?.abort(), []);
  const [nsConventions, setNsConventions] = useState<SystemDoc['conventions']>({});
  const [convOverrides, setConvOverrides] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const sessionRef = useRef<AuctionSession | null>(null);
  const dealRef = useRef<Deal | null>(null);
  const specRef = useRef<DealSpec | null>(null);
  const [dealState, setDealState] = useState<Deal | null>(null);
  const [active, setActive] = useState<ActiveConfig | null>(null);
  const [calls, setCalls] = useState<Call[]>([]);
  const [decisions, setDecisions] = useState<CallDecision[]>([]);
  const [popover, setPopover] = useState<{ index: number; x: number; y: number } | null>(null);
  const [pendingCall, setPendingCall] = useState<{ call: Call; reason: string } | null>(null);
  const tableWrapRef = useRef<HTMLDivElement | null>(null);
  const nsSystemRef = useRef<ReturnType<typeof loadSystem> | null>(null);
  const [ended, setEnded] = useState(false);
  const [contract, setContract] = useState<Contract | null>(null);
  const [started, setStarted] = useState(false);
  const [revealAll, setRevealAll] = useState(false);
  const [showInference, setShowInference] = useState(false);
  const [dd, setDd] = useState<DdResult | null>(null);
  const [analysis, setAnalysis] = useState<{ initial: AssumedContract | null } | null>(null);
  const [ddShown, setDdShown] = useState(false);
  const [ddLoading, setDdLoading] = useState(false);
  const [ddError, setDdError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedSessionId, setSavedSessionId] = useState<number | null>(null);
  const [savedBoardId, setSavedBoardId] = useState<number | null>(null);
  const [setupCollapsed, setSetupCollapsed] = useState(false);

  const conditionSummary = useMemo(() => [
    ...buildDealConditions(conditions).summary,
    ...(filter.trim() || dealInitial.trim() || dealDo.trim() || dealFinal.trim() ? ['脚本筛选'] : []),
    ...(useDD ? [`双明手 ${ddFilter.seat} ${ddFilter.denom} ≥ ${ddFilter.min} 墩`] : []),
  ], [conditions, filter, useDD, ddFilter]);
  const turn: Seat = useMemo(() => auctionState(calls, active?.dealer ?? dealer).turn, [calls, active, dealer]);
  const legal = useMemo(() => (ended ? [] : safeLegal(calls, turn)), [calls, turn, ended]);

  const boardForTable = useMemo<Board | null>(() => {
    if (!dealState || !active) return null;
    const tags: Record<string, string> = {
      Board: '1',
      Dealer: active.dealer,
      Vulnerable: active.vulnerability,
    };
    if (contract) {
      tags.Contract = `${contract.level}${contract.denom}${contract.doubled === 1 ? 'X' : contract.doubled === 2 ? 'XX' : ''}`;
      tags.Declarer = contract.declarer;
    } else if (ended) {
      tags.Contract = 'Pass';
    }
    return {
      tags,
      deal: dealState as unknown as Hands,
      hasDeal: true,
      auction: [],
      auctionStart: active.dealer,
      play: [],
      playStart: active.dealer,
      notes: {},
      comments: [],
    };
  }, [dealState, active, contract, ended]);

  const hiddenSeats = useMemo<Seat[]>(() => {
    if (!active || revealAll) return [];
    return SEATS.filter((s) => s !== active.userSeat);
  }, [active, revealAll]);

  const lastUserIndex = useMemo(() => {
    if (!active) return -1;
    let idx = -1;
    decisions.forEach((d, i) => {
      if (d.seat === active.userSeat) idx = i;
    });
    return idx;
  }, [decisions, active]);

  const selectedDecision = popover && popover.index >= 0 && popover.index < decisions.length ? decisions[popover.index]! : null;

  function openCallPopover(e: React.MouseEvent<HTMLButtonElement>, index: number) {
    if (popover?.index === index) {
      setPopover(null);
      return;
    }
    const wrap = tableWrapRef.current;
    if (!wrap) return;
    const wr = wrap.getBoundingClientRect();
    const cr = e.currentTarget.getBoundingClientRect();
    const width = 320;
    const maxLeft = Math.max(8, wr.width - width - 8);
    const x = Math.min(Math.max(cr.left + cr.width / 2 - wr.left - width / 2, 8), maxLeft);
    const y = cr.bottom - wr.top + 6;
    setPopover({ index, x, y });
  }

  useEffect(() => {
    let cancelled = false;
    setConvOverrides({});
    if (!nsSlug) {
      setNsConventions({});
      return;
    }
    fetch(`/api/systems/${nsSlug}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { definition?: SystemDoc } | null) => {
        if (cancelled) return;
        setNsConventions(data?.definition?.conventions ?? {});
      })
      .catch(() => {
        if (!cancelled) setNsConventions({});
      });
    return () => {
      cancelled = true;
    };
  }, [nsSlug]);

  function toggleRoundConvention(id: string, defaultEnabled: boolean) {
    setConvOverrides((prev) => {
      const next = { ...prev };
      const current = id in next ? next[id]! : defaultEnabled;
      const nextValue = !current;
      if (nextValue === defaultEnabled) delete next[id];
      else next[id] = nextValue;
      return next;
    });
  }

  useEffect(() => {
    if (!popover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-testid="call-popover"]')) return;
      if (target.closest('[data-testid^="auction-cell-"]')) return;
      setPopover(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [popover]);

  const callChecks = useMemo<Record<string, { ok: boolean; reason?: string }>>(() => {
    const out: Record<string, { ok: boolean; reason?: string }> = {};
    const sys = nsSystemRef.current;
    const session = sessionRef.current;
    if (!active || ended || !sys || !dealState || legal.length === 0) return out;
    try {
      const decision = chooseBid({
        system: sys,
        auction: calls,
        dealer: active.dealer,
        vulnerability: active.vulnerability,
        seat: active.userSeat,
        hand: dealState[active.userSeat],
        knowledge: session?.state.knowledge ?? emptyKnowledge(),
      });
      const fallbackOnly = decision.mode === 'fallback'
        && decision.candidates.length > 0
        && decision.candidates.every((c) => c.isFallback);
      for (const call of legal) {
        const entries = decision.candidates.filter((c) => c.call === call && !c.placeholder);
        if (entries.length === 0) {
          let inferred = '';
          try {
            inferred = inferCallMeaning({
              system: sys, auction: calls, dealer: active.dealer, seat: active.userSeat,
              knowledge: session?.state.knowledge ?? emptyKnowledge(),
            }, call).text;
          } catch {
            inferred = '';
          }
          out[call] = {
            ok: false,
            reason: (fallbackOnly
              ? '当前局面体系没有专门规则（未讨论局面，引擎兜底 Pass）'
              : '体系在当前局面没有定义这个叫品') + (inferred ? `；通用语义推断：${inferred}` : ''),
          };
          continue;
        }
        if (call === 'P') {
          const facts = computeCallFacts({
            auction: calls, dealer: active.dealer, seat: active.userSeat, system: sys,
          });
          if (passBlockedByForce(facts)) {
            out[call] = { ok: false, reason: '逼叫尚未结束，未到局且未被争叫时不能 Pass' };
            continue;
          }
        }
        if (entries.some((c) => c.hardMatch || c.status === 'selected')) {
          out[call] = { ok: true };
          continue;
        }
        const best = entries.find((c) => c.exclusion?.stage === 'requires')
          ?? entries.find((c) => c.exclusion?.stage === 'when')
          ?? entries[0];
        const near = best && !best.exclusion?.reason && (best.status === 'near-miss' || best.hardMatch === false)
          ? `近似命中规则 ${best.ruleId ?? '—'}（拟合度 ${typeof best.softScore === 'number' ? best.softScore.toFixed(2) : '低'}），但手牌未完全满足条件`
          : '手牌条件不满足体系规则';
        out[call] = { ok: false, reason: best?.exclusion?.reason ?? near };
      }
    } catch {
      return out;
    }
    return out;
  }, [calls, active, ended, legal, dealState]);

  function requestCall(call: Call) {
    const check = callChecks[call];
    if (check && !check.ok) {
      setPendingCall({ call, reason: check.reason ?? '手牌条件不满足体系规则' });
      return;
    }
    handleCall(call);
  }

  function snapshot(session: AuctionSession) {
    sessionRef.current = session;
    const nextDecisions = [...session.state.decisions];
    setCalls([...session.state.calls]);
    setDecisions(nextDecisions);
    setPopover(null);
    setEnded(session.state.ended);
    setContract(session.state.contract ?? null);
  }

  function advance(session: AuctionSession, cfg: ActiveConfig): AuctionSession {
    let s = session;
    let guard = 0;
    while (!s.state.ended && !s.state.gap && guard < 24) {
      const t = auctionState(s.state.calls, cfg.dealer).turn;
      if (t === cfg.userSeat) break;
      try {
        s = s.autoCall();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        break;
      }
      guard += 1;
    }
    if (s.state.gap) setError(`引擎无匹配规则（体系缺陷）：${s.state.gap.message}`);
    return s;
  }

  async function fetchSystem(slug: string): Promise<{ summary: SystemSummary; doc: SystemDoc; detail: { id: number; version: number } }> {
    const res = await fetch(`/api/systems/${slug}`);
    if (!res.ok) throw new Error(`加载体系失败：${slug}`);
    const data = (await res.json()) as SystemSummary & { definition: SystemDoc };
    return { summary: { id: data.id, slug: data.slug, name: data.name, description: data.description, isBuiltin: data.isBuiltin, isPublic: data.isPublic, version: data.version }, doc: data.definition, detail: { id: data.id, version: data.version } };
  }

  async function handleStart() {
    setError(null);
    setMessage(null);
    const built = buildDealConditions(conditions);
    if (built.errors.length > 0) {
      setError(`发牌条件有误：${built.errors[0]}`);
      return;
    }
    setBusy(true);
    const controller = new AbortController();
    pendingDeal.current = controller;
    setAttempt(0);
    setDd(null);
    setDdShown(false);
    setRevealAll(false);
    setSavedSessionId(null);
    setSavedBoardId(null);
    setPendingCall(null);
    const cfg: ActiveConfig = { mode, userSeat, dealer, vulnerability, ns: { systemId: 0, version: 0 }, ew: null };
    try {
      const nsInfo = await fetchSystem(nsSlug);
      const ewInfo = mode === 'with-opponent' ? await fetchSystem(ewSlug) : null;
      cfg.ns = { systemId: nsInfo.detail.id, version: nsInfo.detail.version };
      cfg.ew = ewInfo ? { systemId: ewInfo.detail.id, version: ewInfo.detail.version } : null;
      const nsSystem = loadSystem(nsInfo.doc, { overrides: { conventions: convOverrides } });
      nsSystemRef.current = nsSystem;
      const ewSystem = ewInfo ? loadSystem(ewInfo.doc, { overrides: {} }) : undefined;
      const actualSeed = seed.trim() || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
      const spec: DealSpec = {
        dealer: cfg.dealer,
        vulnerability: cfg.vulnerability,
        seed: actualSeed,
        seats: built.seats,
        predeal: built.predeal.length > 0 ? built.predeal : undefined,
        maxAttempts: built.maxAttempts,
      };
      const script = buildDealScript({ accept: filter, initial: dealInitial, do: dealDo, final: dealFinal });
      const advanced = { script, dd: useDD ? ddFilter : undefined };
      const result = !advanced.script && !useDD ? dealConstrained(spec) :
        (await (await import('@hayato/bridge-deal/batch')).runDeals(spec, {
          ...advanced, signal: controller.signal, onAttempt: setAttempt,
          solve: async deal => {
            const pbn = dealToPbn(deal);
            const solved = await solveDd({ key: `${pbn}|${cfg.dealer}|${cfg.vulnerability}`, deal: pbn, dealer: cfg.dealer, vul: cfg.vulnerability });
            const tricks = Object.fromEntries(['S', 'H', 'D', 'C', 'NT'].map((s, i) => [s,
              Object.fromEntries(SEATS.map((seat, j) => [seat, solved.table[i]?.[j]]))]));
            const par = { nsScore: solved.par.score, contracts: solved.par.contracts };
            if (!(script ?? '').includes('ddAllTricks')) return { tricks, par };
            return { tricks, par, allTricks: await solveAllOpeningLeads(deal) };
          },
        })).results[0]!;
      controller.signal.throwIfAborted();
      specRef.current = Object.assign(spec, { advanced });
      dealRef.current = result.deal;
      setDealState(result.deal);
      let session = createSession({
        system: nsSystem,
        oppSystem: ewSystem,
        deal: result.deal,
        dealer: cfg.dealer,
        vulnerability: cfg.vulnerability,
        userSeat: cfg.userSeat,
        mode: cfg.mode,
        seed: actualSeed,
        engineConfig: DEFAULT_ENGINE_CONFIG,
      });
      session = advance(session, cfg);
      setActive(cfg);
      snapshot(session);
      setStarted(true);
      setSetupCollapsed(true);
    } catch (e) {
      if (controller.signal.aborted) setMessage('已取消发牌');
      else if (e instanceof DealUnsatisfiableError) setError(`发牌失败：${e.message}${e.hint.length ? `（${e.hint.join('；')}）` : ''}`);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      pendingDeal.current = null;
      setBusy(false);
    }
  }

  function handleCall(call: Call) {
    const session = sessionRef.current;
    if (!session || ended || !active) return;
    setError(null);
    try {
      let next = session.apply(call);
      next = advance(next, active);
      snapshot(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** 撤回我上一次叫牌（连同其后的引擎自动叫牌），回到上次轮到我时的局面 */
  function handleUndoLast() {
    const session = sessionRef.current;
    if (!session || !active || lastUserIndex < 0) return;
    setError(null);
    try {
      let next = session.undoTo(lastUserIndex);
      next = advance(next, active);
      snapshot(next);
      setDd(null);
      setDdShown(false);
      setRevealAll(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleShowDd() {
    const deal = dealRef.current;
    if (!deal || !active) return;
    setDdLoading(true);
    setDdError(null);
    try {
      const dealPbn = dealToPbn(deal);
      const result = await solveDd({ key: `${dealPbn}|${active.dealer}|${active.vulnerability}`, deal: dealPbn, dealer: active.dealer, vul: active.vulnerability });
      setDd(result);
      if (boardForTable) {
        const job = buildDdJob(boardForTable);
        if (job) putCachedDd(job.key, result);
      }
      setDdShown(true);
      setRevealAll(true);
    } catch (e) {
      setDdError(e instanceof Error ? e.message : String(e));
    } finally {
      setDdLoading(false);
    }
  }

  function toggleDdVisibility() {
    if (!dd) {
      void handleShowDd();
      return;
    }
    setDdShown((prev) => {
      const next = !prev;
      setRevealAll(next);
      return next;
    });
  }

  async function handleSaveRecord() {
    const session = sessionRef.current;
    if (!session || !specRef.current || !active) return;
    setSaving(true);
    setError(null);
    try {
      const ns = active.ns;
      const ew = active.ew;
      const res = await fetch('/api/practice/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: active.mode, userSeat: active.userSeat, dealer: active.dealer, vulnerability: active.vulnerability,
          seed: String(specRef.current.seed),
          dealSpec: { ...specRef.current, accept: undefined },
          deal: dealRef.current,
          ns: { ...ns, overrides: { conventions: convOverrides } },
          ew: ew ? { ...ew, overrides: {} } : null,
          engineConfig: DEFAULT_ENGINE_CONFIG,
          calls: session.state.calls,
          decisions: session.state.decisions,
          contractLabel: contract ? contractLabel(contract) : null,
          status: dd ? 'reviewed' : 'auction_ended',
          dd: dd ? { table: { tricks: ddToTricks(dd.table), ...(dd.par ? { par: { nsScore: dd.par.score, contracts: dd.par.contracts } } : {}) } } : null,
        }),
      });
      const data = (await res.json()) as { id?: number; error?: string };
      if (!res.ok) throw new Error(data.error ?? '保存失败');
      setSavedSessionId(data.id ?? null);
      setMessage('练习记录已保存');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBoard() {
    if (!savedSessionId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/practice/sessions/${savedSessionId}/save-board`, { method: 'POST' });
      const data = (await res.json()) as { boardId?: number; alreadySaved?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? '保存为牌局失败');
      setSavedBoardId(data.boardId ?? null);
      setMessage('已保存为牌局（自动打上「练习场」标签）');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function handlePickDdContract(pick: { denom: string; declarer: Seat; tricks: number }) {
    setAnalysis({
      initial: contractFromDdCell({ denom: pick.denom as 'S' | 'H' | 'D' | 'C' | 'NT', declarer: pick.declarer, tricks: pick.tricks }),
    });
  }

  const knowledge = sessionRef.current?.state.knowledge;

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface" data-testid="practice-setup">
        {busy && (useDD || filter.trim() || dealInitial.trim() || dealDo.trim() || dealFinal.trim()) && (
          <div className="flex items-center gap-2 px-3 py-2 text-xs" role="status">
            已尝试 {attempt} 次
            <button className="btn btn-surface btn-sm" onClick={() => pendingDeal.current?.abort()}>取消发牌</button>
          </div>
        )}
        {setupCollapsed && started && active ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2" data-testid="practice-setup-collapsed">
            <span className="eyebrow shrink-0">练习设置</span>
            <span className="min-w-0 flex-1 truncate text-xs text-ink-2" data-testid="practice-setup-summary">
              {active.mode === 'no-opponent' ? '无对手' : '有敌手'} · 坐 {active.userSeat}（{SEAT_LABEL[active.userSeat]}） · 发牌人 {active.dealer} · {vulLabel(active.vulnerability)} · {
                systems.find((x) => x.slug === nsSlug)?.name ?? nsSlug
              }{active.mode === 'with-opponent' ? ` · EW ${systems.find((x) => x.slug === ewSlug)?.name ?? ewSlug}` : ''}{conditionSummary.length > 0 ? ` · ${conditionSummary.join('；')}` : ' · 随机牌'}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button data-testid="practice-start" className="btn btn-primary btn-sm" onClick={handleStart} disabled={busy || systems.length === 0}>
                {busy ? '发牌中…' : '重新发牌'}
              </button>
              <button
                type="button"
                data-testid="practice-setup-toggle"
                className="btn btn-surface btn-sm"
                onClick={() => setSetupCollapsed(false)}
              >
                <SlidersHorizontal size={14} /> 修改设置
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="eyebrow">练习设置</div>
                <p className="mt-1 text-sm text-ink-2">选好模式、座位和体系后发牌。约定叫只覆盖本局。</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button data-testid="practice-start" className="btn btn-primary min-h-11" onClick={handleStart} disabled={busy || systems.length === 0}>
                  {busy ? '发牌中…' : started ? '重新发牌' : '发牌并开始'}
                </button>
                {started && (
                  <button
                    type="button"
                    data-testid="practice-setup-toggle"
                    className="btn btn-ghost min-h-11"
                    onClick={() => setSetupCollapsed(true)}
                    title="收起设置，给牌桌和叫牌进程让出首屏"
                  >
                    收起
                  </button>
                )}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block min-w-0" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">模式</span>
                <SelectField wrapperClassName="block" data-testid="practice-mode" className={COMPACT_INPUT} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  <option value="no-opponent">无对手（搭档引擎代叫）</option>
                  <option value="with-opponent">有敌手（东西体系代叫）</option>
                </SelectField>
              </label>
              <label className="block min-w-0" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">我的座位</span>
                <SelectField wrapperClassName="block" data-testid="practice-seat" className={COMPACT_INPUT} value={userSeat} onChange={(e) => setUserSeat(e.target.value as Seat)}>
                  {SEATS.map((s) => <option key={s} value={s}>{s}（{SEAT_LABEL[s]}）</option>)}
                </SelectField>
              </label>
              <label className="block min-w-0" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">发牌人</span>
                <SelectField wrapperClassName="block" data-testid="practice-dealer" className={COMPACT_INPUT} value={dealer} onChange={(e) => setDealer(e.target.value as Seat)}>
                  {SEATS.map((s) => <option key={s} value={s}>{s}（{SEAT_LABEL[s]}）</option>)}
                </SelectField>
              </label>
              <label className="block min-w-0" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">局况</span>
                <SelectField wrapperClassName="block" data-testid="practice-vul" className={COMPACT_INPUT} value={vulnerability} onChange={(e) => setVulnerability(e.target.value as Vulnerability)}>
                  {VUL_OPTIONS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                </SelectField>
              </label>
              <label className="block min-w-0 sm:col-span-2" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">NS 体系</span>
                <SelectField wrapperClassName="block" data-testid="practice-ns" className={COMPACT_INPUT} value={nsSlug} onChange={(e) => setNsSlug(e.target.value)}>
                  {systems.map((x) => <option key={x.slug} value={x.slug}>{x.name}{x.isBuiltin ? '（预置）' : x.isPublic ? '（公开）' : '（我的·私有）'}</option>)}
                </SelectField>
              </label>
              {mode === 'with-opponent' && (
                <label className="block min-w-0 sm:col-span-2" data-practice-field="">
                  <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">EW 体系</span>
                  <SelectField wrapperClassName="block" data-testid="practice-ew" className={COMPACT_INPUT} value={ewSlug} onChange={(e) => setEwSlug(e.target.value)}>
                    {systems.map((x) => <option key={x.slug} value={x.slug}>{x.name}{x.isBuiltin ? '（预置）' : x.isPublic ? '（公开）' : '（我的·私有）'}</option>)}
                  </SelectField>
                </label>
              )}
              <label className="block min-w-0 sm:col-span-2" data-practice-field="">
                <span className="mb-2 block text-xs font-medium text-muted" data-practice-label="">种子（留空随机）</span>
                <input data-testid="practice-seed" className={COMPACT_INPUT} value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="可复现种子" />
              </label>
            </div>
            {systems.length === 0 && <div className="mt-2 text-sm text-ink-2">暂无可用体系</div>}

            {Object.keys(nsConventions).length > 0 && (
              <div className="mt-4 rounded-2xl border border-line bg-surface-2/50 p-3" data-testid="round-conventions">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-medium text-ink">本局约定叫</div>
                  <div className="text-xs text-ink-3">
                    体系默认 {Object.values(nsConventions).filter((c) => c.enabled).length} 项启用
                    {Object.keys(convOverrides).length > 0 ? ` · 本局已覆盖 ${Object.keys(convOverrides).length} 项` : ''}
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(nsConventions).map(([id, c]) => {
                    const on = convOverrides[id] ?? c.enabled;
                    const overridden = id in convOverrides;
                    return (
                      <label key={id} className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border px-3 py-2 ${on ? 'border-primary/30 bg-primary/5' : 'border-line bg-surface'}`} title={c.description || c.name}>
                        <input
                          type="checkbox"
                          data-testid={`round-conv-${id}`}
                          className="mt-1"
                          checked={on}
                          onChange={() => toggleRoundConvention(id, c.enabled)}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm text-ink">{c.name}</span>
                          {overridden && <span className="text-[11px] text-primary">本局覆盖</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-4 border-t border-line pt-4">
              <DealConditionEditor
                embedded
                value={conditions}
                preset={presetKey}
                extraConfigured={Boolean(filter.trim() || dealInitial.trim() || dealDo.trim() || dealFinal.trim() || useDD)}
                extraDrawer={(
                  <fieldset disabled={busy} className="mt-5 space-y-3 rounded-2xl border border-line bg-surface-2/40 p-3">
                    <legend className="px-1 text-sm font-medium text-ink">脚本与双明手</legend>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" data-testid="deal-dd-enable" checked={useDD} onChange={e => setUseDD(e.target.checked)} />
                      双明手最低墩数（逐副求解，耗时较长）
                    </label>
                    {useDD && (
                      <div className="grid grid-cols-3 gap-2">
                        <SelectField wrapperClassName="block" aria-label="定约庄家" className={COMPACT_INPUT} value={ddFilter.seat} onChange={e => setDdFilter({ ...ddFilter, seat: e.target.value as Seat })}>
                          {SEATS.map(s => <option key={s} value={s}>{SEAT_LABEL[s]}</option>)}
                        </SelectField>
                        <SelectField wrapperClassName="block" aria-label="定约花色" className={COMPACT_INPUT} value={ddFilter.denom} onChange={e => setDdFilter({ ...ddFilter, denom: e.target.value as DDFilter['denom'] })}>
                          {['S', 'H', 'D', 'C', 'NT'].map(s => <option key={s}>{s}</option>)}
                        </SelectField>
                        <input aria-label="最少墩数" className={COMPACT_INPUT} data-testid="deal-dd-min" type="number" min={0} max={13} value={ddFilter.min} onChange={e => setDdFilter({ ...ddFilter, min: Number(e.target.value) })} />
                      </div>
                    )}
                    <label className="label">initial（可选，发牌前执行）
                      <textarea data-testid="deal-initial" aria-label="initial" className="input mt-1.5 min-h-[4.5rem] font-mono text-xs" value={dealInitial} onChange={e => setDealInitial(e.target.value)} placeholder="state.n = 0" />
                    </label>
                    <label className="label">筛选表达式 accept（可选，返回 true 时接受）
                      <textarea data-testid="deal-script" aria-label="筛选表达式" className="input mt-1.5 min-h-[4.5rem] font-mono text-xs" value={filter} onChange={e => setFilter(e.target.value)} placeholder="d.S.hcp + d.N.hcp >= 25 && d.S.S.length >= 5" />
                    </label>
                    <label className="label">do（可选，每副接受后执行）
                      <textarea data-testid="deal-do" aria-label="do" className="input mt-1.5 min-h-[4.5rem] font-mono text-xs" value={dealDo} onChange={e => setDealDo(e.target.value)} placeholder="state.n = (state.n ?? 0) + 1" />
                    </label>
                    <label className="label">final（可选，结束时执行）
                      <textarea data-testid="deal-final" aria-label="final" className="input mt-1.5 min-h-[4.5rem] font-mono text-xs" value={dealFinal} onChange={e => setDealFinal(e.target.value)} placeholder="state.n" />
                    </label>
                    <p className="text-xs leading-5 text-ink-2">脚本语言是 JavaScript。d.S 为南手，可用 hcp、shape、controls、qp、losers 等指标。开启双明手后可用 d.dd 和 d.par。</p>
                  </fieldset>
                )}
                onChange={(next) => {
                  setConditions(next);
                  setPresetKey('custom');
                }}
                onPresetChange={(p) => {
                  setPresetKey(p);
                  setConditions(applyConditionPreset(p));
                }}
              />
            </div>
          </div>
        )}
        {error && <div className="mx-3 mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}
        {message && <div className="mx-3 mb-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{message}</div>}
      </section>

      {started && active && boardForTable && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-12">
            {/* 左：牌桌（PC 端占 7 列，随列宽收缩，不再整屏大图） */}
            <div className="xl:col-span-7">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="eyebrow">牌桌 · 你坐 {active.userSeat}（{SEAT_LABEL[active.userSeat]}）</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-xs text-ink-2">
                      发牌人 {active.dealer} · 局况 {active.vulnerability === 'None' ? '双无' : active.vulnerability === 'All' ? '双有' : active.vulnerability}
                      {hiddenSeats.length > 0 ? ' · 其他三家手牌已遮挡' : ' · 四明手'}
                    </div>
                    {dd && (
                      <button
                        type="button"
                        data-testid="practice-dd-eye"
                        aria-pressed={ddShown}
                        aria-label={ddShown ? '隐藏双明手' : '显示双明手'}
                        title={ddShown ? '隐藏双明手并重新遮挡其他三家手牌' : '显示双明手并亮出四家手牌'}
                        onClick={toggleDdVisibility}
                        className="btn btn-surface btn-sm"
                      >
                        {ddShown ? <EyeOff size={14} /> : <Eye size={14} />}
                        {ddShown ? '隐藏双明手' : '显示双明手'}
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-3">
                  <BridgeTable board={boardForTable} hiddenSeats={hiddenSeats} />
                </div>
                {hiddenSeats.length > 0 && (
                  <p className="mt-2 text-xs text-ink-2">其他三家手牌已遮挡。定约确定后，点「查看双明手」会亮出四家牌张与双明手结果。</p>
                )}
              </section>
            </div>

            {/* 右：叫牌进程表格 + 叫牌卡 / 结束区 */}
            <div className="space-y-4 xl:col-span-5">
              <section className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="eyebrow">叫牌进程</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="practice-undo-last"
                      className="btn btn-surface btn-sm"
                      onClick={handleUndoLast}
                      disabled={lastUserIndex < 0}
                      title="撤回你上一次叫牌（连同其后的引擎自动叫牌），回到上次轮到你时的局面"
                    >
                      <Undo2 size={14} /> 撤回上一步
                    </button>
                    <button type="button" data-testid="inference-drawer-toggle" className="btn btn-surface btn-sm" onClick={() => setShowInference((v) => !v)}>
                      <PanelRight size={14} /> 叫牌含义
                    </button>
                  </div>
                </div>

                <div ref={tableWrapRef} className="relative mt-3" data-testid="auction-table">
                  <AuctionTable
                    calls={decisions.map((d, i) => ({
                      call: d.call,
                      alert: Boolean(d.alert?.required),
                      mode: d.mode,
                      index: i,
                    }))}
                    dealer={active.dealer}
                    selectedIndex={popover ? popover.index : null}
                    onCellClick={(index, e) => openCallPopover(e, index)}
                    footerLeft={`${SEAT_FULL_NAME[active.dealer]}开叫 · 共 ${decisions.length} 个叫品${ended ? ' · 已结束' : ''}`}
                    footerRight={ended ? <span className="chip">{contract ? '已结束' : '全部 Pass'}</span> : null}
                  />

                  {popover && selectedDecision && (
                    <div
                      role="dialog"
                      aria-label="叫品详情"
                      data-testid="call-popover"
                      className="absolute z-40 w-80 max-w-[85vw] rounded-xl border border-line bg-surface p-3 shadow-2xl"
                      style={{ left: popover.x, top: popover.y }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-ink">{selectedDecision.seat} · {callText(selectedDecision.call)}</span>
                          <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${selectedDecision.mode === 'user' && selectedDecision.modeDetail?.gap === 'outside-rule' ? 'border-amber-500/40 bg-amber-500/10 text-amber-700' : (MODE_TONE[selectedDecision.mode] ?? MODE_TONE.user)}`}>
                            {selectedDecision.mode === 'user' && selectedDecision.modeDetail?.gap === 'outside-rule'
                              ? '用户·条件偏差'
                              : (MODE_LABEL[selectedDecision.mode] ?? selectedDecision.mode)}
                          </span>
                          {selectedDecision.ruleId && (
                            <code className="rounded border border-line bg-surface-2 px-1 py-0.5 font-mono text-[10px] text-ink-2">{selectedDecision.ruleId}</code>
                          )}
                          {selectedDecision.alert?.required && <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">Alert</span>}
                        </div>
                        <button
                          type="button"
                          data-testid="call-popover-close"
                          aria-label="关闭叫品详情"
                          className="shrink-0 rounded-md p-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink"
                          onClick={() => setPopover(null)}
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <div className="mt-1.5 max-h-72 overflow-y-auto pr-1">
                        <p className="text-xs text-ink-2">{selectedDecision.explain}</p>
                        {selectedDecision.alert?.required && selectedDecision.alert.text && (
                          <div className="mt-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-800">
                            Alert：{selectedDecision.alert.text}
                          </div>
                        )}
                        {establishesChips(selectedDecision.establishes).length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {establishesChips(selectedDecision.establishes).map((chip) => (
                              <span key={chip} className="rounded-md border border-indigo-500/20 bg-indigo-500/5 px-1.5 py-0.5 text-[10px] text-indigo-700">{chip}</span>
                            ))}
                          </div>
                        )}
                        {selectedDecision.candidates.length > 0 && (
                          <div className="mt-2 border-t border-line/70 pt-2">
                            <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-ink-3">候选与排除（{selectedDecision.candidates.filter((c) => !c.placeholder).length}）</div>
                            <ul className="space-y-1 text-[11px]">
                              {selectedDecision.candidates.filter((c) => !c.placeholder).slice(0, 8).map((c, ci) => (
                                <li key={ci} className="flex items-start gap-1.5 text-ink-2">
                                  <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[10px] ${callTone(c.call)}`}>{callText(c.call)}</span>
                                  <span className="min-w-0">
                                    {CANDIDATE_STATUS[c.status] ?? c.status}
                                    {c.ruleId ? ` · ${c.ruleId}` : ''}
                                    {typeof c.softScore === 'number' ? ` · 软分 ${c.softScore.toFixed(2)}` : ''}
                                    {c.exclusion?.reason ? `：${c.exclusion.reason}` : ''}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-ink-3">点击表格里的任意叫品，弹出查看理由、Alert、命中规则与候选排除；再次点击可关闭。</p>
              </section>

              {!ended ? (
                <section className="rounded-2xl border border-line bg-surface p-4" data-testid="call-pad">
                  <div className="flex items-center justify-between gap-2">
                    <div className="eyebrow">叫牌卡</div>
                    <div className="text-xs text-ink-2">
                      轮到 <strong className="text-ink">{turn}（{SEAT_LABEL[turn]}）</strong>叫牌{legal.length === 0 ? '（叫牌已结束）' : ''}
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-5 gap-1">
                    {([1, 2, 3, 4, 5, 6, 7] as const).map((level) => (
                      DENOM_ORDER.map((denom) => {
                        const call = `${level}${denom}` as Call;
                        return (
                          <button
                            key={call}
                            type="button"
                            data-testid={`call-btn-${call}`}
                        aria-label={callText(call)}
                            className="relative rounded-lg border border-line bg-surface-2 px-1 py-1.5 text-xs font-medium transition hover:border-primary/40 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-25"
                            disabled={!legal.includes(call)}
                            onClick={() => requestCall(call)}
                          >
                            {callText(call)}
                            {callChecks[call] && !callChecks[call].ok && (
                              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" title="不符合体系：点击后需要确认" />
                            )}
                          </button>
                        );
                      })
                    ))}
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1">
                    {(['P', 'X', 'XX'] as Call[]).map((call) => (
                      <button
                        key={call}
                        type="button"
                        data-testid={`call-btn-${call}`}
                        aria-label={callText(call)}
                        className="relative rounded-lg border border-line bg-surface-2 px-1 py-1.5 text-xs font-medium transition hover:border-primary/40 hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-25"
                        disabled={!legal.includes(call)}
                        onClick={() => requestCall(call)}
                      >
                        {callText(call)}
                        {callChecks[call] && !callChecks[call].ok && (
                          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" title="不符合体系：点击后需要确认" />
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              ) : (
                <section className="rounded-2xl border border-line bg-surface p-4" data-testid="auction-ended-panel">
                  <div className="eyebrow">叫牌结束</div>
                  <div className="mt-1 text-sm font-medium">{contract ? `定约 ${contractLabel(contract)}，${SEAT_LABEL[contract.declarer]}家主打` : '全部 Pass'}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button data-testid="practice-dd-btn" className="btn btn-primary btn-sm" onClick={toggleDdVisibility} disabled={ddLoading}>
                      {ddLoading ? '计算双明手…' : dd ? (ddShown ? <><EyeOff size={14} /> 隐藏双明手</> : <><Eye size={14} /> 显示双明手</>) : '查看双明手'}
                    </button>
                    {!loggedIn && <span className="text-xs text-ink-2">登录后可保存练习记录与牌局</span>}
                    {loggedIn && !savedSessionId && <button className="btn btn-surface btn-sm" onClick={handleSaveRecord} disabled={saving}>{saving ? '保存中…' : '保存练习记录'}</button>}
                    {loggedIn && savedSessionId && !savedBoardId && <button className="btn btn-surface btn-sm" onClick={handleSaveBoard} disabled={saving}>保存为牌局</button>}
                    {savedBoardId && <Link className="text-sm text-primary underline" href={`/boards/${savedBoardId}`}>查看牌局 #{savedBoardId}</Link>}
                  </div>
                  <div className="mt-1.5 text-[11px] text-ink-3">叫牌不满意可以点上方「撤回上一步」继续修改。</div>
                  {ddError && <div className="mt-2 text-sm text-red-600">双明手计算失败：{ddError}</div>}
                  {dd && ddShown && boardForTable && (
                    <div className="mt-3" data-testid="dd-panel">
                      <DdPanel board={boardForTable} onPickContract={handlePickDdContract} />
                      <p className="mt-2 rounded-lg border border-line bg-surface-2/50 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-ink-2">
                        点击上表任意墩数格子 → 以该定约进入<strong className="text-ink">双明手分析模式</strong>，可逐张出牌并看每张候选牌的双明手结果。
                      </p>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>

        </div>
      )}

      {showInference && knowledge && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35" data-testid="inference-drawer-overlay" onClick={() => setShowInference(false)}>
          <aside
            className="flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl"
            data-testid="inference-drawer"
            role="dialog"
            aria-label="推断面板"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <div className="eyebrow">叫牌含义</div>
                <div className="text-[11.5px] text-ink-3">先看每一口叫品的公开含义，再看各家目前被推断出的手牌范围</div>
              </div>
              <button type="button" className="btn-icon-bordered h-8 w-8" onClick={() => setShowInference(false)} aria-label="关闭推断面板">
                <X size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <section className="rounded-xl border border-line bg-surface-2/60 p-3">
                <div className="text-xs font-medium text-ink">现在的结论</div>
                <p className="mt-1 text-sm text-ink">
                  {ended
                    ? (contract ? `叫牌结束，定约 ${contractLabel(contract)}，${SEAT_LABEL[contract.declarer]}家主打。` : '叫牌结束，全部 Pass。')
                    : `叫牌还在进行，已经叫了 ${decisions.length} 口。`}
                </p>
                {decisions.length > 0 && (
                  <p className="mt-1 text-xs text-ink-2">
                    最近一口：{SEAT_LABEL[decisions[decisions.length - 1]!.seat]}家 {callText(decisions[decisions.length - 1]!.call)}。
                    {decisions[decisions.length - 1]!.explain || '这一口没有公开说明。'}
                  </p>
                )}
              </section>
              <section>
                <div className="text-xs font-medium text-ink">叫牌过程</div>
                <ol className="mt-2 space-y-2">
                  {decisions.map((d, i) => (
                    <li key={`${d.seat}-${i}`} className="rounded-xl border border-line bg-surface-2/50 p-3">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-semibold">{i + 1}. {SEAT_LABEL[d.seat]}家 {callText(d.call)}</span>
                        <span className={`rounded-full border px-1.5 py-0.5 text-[10px] ${MODE_TONE[d.mode] ?? MODE_TONE.user}`}>{MODE_LABEL[d.mode] ?? d.mode}</span>
                      </div>
                      <p className="mt-1 text-xs text-ink-2">{d.explain || '这一口没有公开说明'}</p>
                    </li>
                  ))}
                  {decisions.length === 0 && <li className="text-xs text-ink-2">还没有叫品</li>}
                </ol>
              </section>
              <section>
                <div className="text-xs font-medium text-ink">各家目前的推断</div>
                <div className="mt-2 space-y-2.5">
                  {SEATS.map((s) => {
                    const k = knowledge.bySeat[s];
                    return (
                      <div key={s} className="rounded-xl border border-line bg-surface-2/50 p-3">
                        <div className="text-sm font-medium">{SEAT_LABEL[s]}家</div>
                        {k.shows.length === 0 && k.denies.length === 0 ? <div className="mt-1 text-xs text-ink-2">还没有从叫品推出手牌范围</div> : (
                          <div className="mt-1 space-y-1 text-xs text-ink-2">
                            {k.shows.length > 0 && (
                              <ul className="space-y-0.5">
                                {k.shows.map((e, i) => <li key={`s${i}`}>显示：{safeDescribe(e.constraint)}</li>)}
                              </ul>
                            )}
                            {k.denies.length > 0 && (
                              <details>
                                <summary className="cursor-pointer text-ink-3">排除了 {k.denies.length} 种可能</summary>
                                <ul className="mt-1 space-y-0.5">
                                  {k.denies.map((e, i) => <li key={`d${i}`}>排除：{safeDescribe(e.constraint)}</li>)}
                                </ul>
                              </details>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </aside>
        </div>
      )}

      {analysis && boardForTable && (
        <PracticeAnalysis
          board={boardForTable}
          initialContract={analysis.initial}
          onClose={() => setAnalysis(null)}
        />
      )}

      {pendingCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setPendingCall(null)}>
          <div
            role="dialog"
            aria-label="叫品不符合体系"
            data-testid="call-confirm-dialog"
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700"><AlertTriangle size={15} /></span>
              <div>
                <h2 className="text-base font-semibold">这个叫品不符合当前体系</h2>
                <p className="mt-1 text-sm text-ink-2">
                  你准备叫 <span className="font-semibold text-ink">{callText(pendingCall.call)}</span>，但按当前 NS 体系与本局约定叫设置：
                </p>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800" data-testid="call-confirm-reason">
              {pendingCall.reason}
            </div>
            <p className="mt-2 text-xs text-ink-3">可以取消后改叫符合体系的叫品，或确认仍然这样叫（练习模式允许自由尝试，会被记录）。</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" data-testid="call-confirm-cancel" className="btn btn-surface btn-sm" onClick={() => setPendingCall(null)}>取消</button>
              <button
                type="button"
                data-testid="call-confirm-accept"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const call = pendingCall.call;
                  setPendingCall(null);
                  handleCall(call);
                }}
              >
                仍然叫 {callText(pendingCall.call)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function safeLegal(calls: Call[], seat: Seat): Call[] {
  try {
    return legalCalls(calls, seat);
  } catch {
    return [];
  }
}
function safeDescribe(constraint: Parameters<typeof describeConstraint>[0]): string {
  try {
    return describeConstraint(constraint);
  } catch {
    return '（无法描述）';
  }
}
function contractLabel(c: Contract): string {
  return `${c.level}${c.denom === 'NT' ? 'NT' : SUIT_SYMBOL[c.denom]}${c.doubled === 1 ? 'X' : c.doubled === 2 ? 'XX' : ''}`;
}
function ddToTricks(table: number[][]): Record<string, Record<string, number>> {
  const denoms = ['S', 'H', 'D', 'C', 'NT'];
  const seats = ['N', 'E', 'S', 'W'];
  const out: Record<string, Record<string, number>> = {};
  denoms.forEach((denom, r) => {
    out[denom] = {};
    seats.forEach((seat, c) => {
      out[denom]![seat] = table[r]?.[c] ?? 0;
    });
  });
  return out;
}
