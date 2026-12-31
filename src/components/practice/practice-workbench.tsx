'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  auctionState, dealToPbn, legalCalls, SEATS,
  type Call, type Contract, type Deal, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import { C, describe as describeConstraint } from '@hayato/bridge-constraints';
import { DealUnsatisfiableError, dealConstrained, type DealSpec } from '@hayato/bridge-deal';
import { loadSystem, type SystemDoc, type SystemOverrides } from '@hayato/bridge-system';
import { DEFAULT_ENGINE_CONFIG, createSession, type AuctionSession, type CallDecision } from '@hayato/bridge-engine';
import { solveDd } from '@/lib/client/dd-client';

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
type Preset = 'random' | 's-15-17-balanced' | 'n-15-17-balanced';

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const DENOM_ORDER = ['C', 'D', 'H', 'S', 'NT'] as const;
const SEAT_LABEL: Record<Seat, string> = { N: '北', E: '东', S: '南', W: '西' };
const PRESET_LABEL: Record<Preset, string> = {
  random: '随机牌（无约束）',
  's-15-17-balanced': '南家 15-17 点均型',
  'n-15-17-balanced': '北家 15-17 点均型',
};

function formatHand(hand: Deal[Seat]): string {
  return (['S', 'H', 'D', 'C'] as const)
    .map((suit) => `${SUIT_SYMBOL[suit]}${hand[suit].length ? hand[suit].join('') : '—'}`)
    .join('  ');
}

function callText(call: Call): string {
  if (call === 'P') return 'Pass';
  if (call === 'X') return 'X';
  if (call === 'XX') return 'XX';
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  return m ? `${m[1]}${m[2] === 'NT' ? 'NT' : SUIT_SYMBOL[m[2]!]}` : call;
}

function presetConstraint(preset: Preset): Partial<Record<Seat, ReturnType<typeof C.hcp>>> {
  if (preset === 'random') return {};
  const balanced = C.and(C.hcp(15, 17), C.shape('(4333)'), C.len('H', 0, 4), C.len('S', 0, 4));
  return preset === 's-15-17-balanced' ? { S: C.and(C.hcp(15, 17), C.or(C.shape('(4333)'), C.shape('(4432)'), C.shape('(5332)'))) } : { N: balanced };
}

export default function PracticeWorkbench({ systems, loggedIn }: { systems: SystemSummary[]; loggedIn: boolean }) {
  const builtin = systems.filter((s) => s.isBuiltin);
  const [mode, setMode] = useState<Mode>('no-opponent');
  const [userSeat, setUserSeat] = useState<Seat>('S');
  const [nsSlug, setNsSlug] = useState(builtin[0]?.slug ?? systems[0]?.slug ?? '');
  const [ewSlug, setEwSlug] = useState(builtin[0]?.slug ?? systems[0]?.slug ?? '');
  const [preset, setPreset] = useState<Preset>('random');
  const [seed, setSeed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const sessionRef = useRef<AuctionSession | null>(null);
  const dealRef = useRef<Deal | null>(null);
  const specRef = useRef<DealSpec | null>(null);
  const [calls, setCalls] = useState<Call[]>([]);
  const [decisions, setDecisions] = useState<CallDecision[]>([]);
  const [ended, setEnded] = useState(false);
  const [contract, setContract] = useState<Contract | null>(null);
  const [started, setStarted] = useState(false);
  const [showInference, setShowInference] = useState(false);
  const [dd, setDd] = useState<{ table: number[][]; par: { score: number; contracts: string[] }; ms: number } | null>(null);
  const [ddLoading, setDdLoading] = useState(false);
  const [ddError, setDdError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedSessionId, setSavedSessionId] = useState<number | null>(null);
  const [savedBoardId, setSavedBoardId] = useState<number | null>(null);

  const dealer: Seat = 'N';
  const vulnerability: Vulnerability = 'None';
  const turn: Seat = useMemo(() => auctionState(calls, dealer).turn, [calls]);
  const legal = useMemo(() => (ended ? [] : safeLegal(calls, turn)), [calls, turn, ended]);

  function snapshot(session: AuctionSession) {
    sessionRef.current = session;
    setCalls([...session.state.calls]);
    setDecisions([...session.state.decisions]);
    setEnded(session.state.ended);
    setContract(session.state.contract ?? null);
  }

  function advance(session: AuctionSession): AuctionSession {
    let s = session;
    let guard = 0;
    while (!s.state.ended && !s.state.gap && guard < 24) {
      const t = auctionState(s.state.calls, dealer).turn;
      if (t === userSeat) break;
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
    setBusy(true);
    setError(null);
    setMessage(null);
    setDd(null);
    setSavedSessionId(null);
    setSavedBoardId(null);
    try {
      const nsInfo = await fetchSystem(nsSlug);
      const ewInfo = mode === 'with-opponent' ? await fetchSystem(ewSlug) : null;
      const nsSystem = loadSystem(nsInfo.doc, { overrides: {} });
      const ewSystem = ewInfo ? loadSystem(ewInfo.doc, { overrides: {} }) : undefined;
      const actualSeed = seed.trim() || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
      const spec: DealSpec = { dealer, vulnerability, seed: actualSeed, seats: presetConstraint(preset) };
      specRef.current = spec;
      const result = dealConstrained(spec);
      dealRef.current = result.deal;
      let session = createSession({
        system: nsSystem,
        oppSystem: ewSystem,
        deal: result.deal,
        dealer,
        vulnerability,
        userSeat,
        mode,
        seed: actualSeed,
        engineConfig: DEFAULT_ENGINE_CONFIG,
      });
      session = advance(session);
      snapshot(session);
      setStarted(true);
    } catch (e) {
      if (e instanceof DealUnsatisfiableError) setError(`发牌失败：${e.message}${e.hint.length ? `（${e.hint.join('；')}）` : ''}`);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function handleCall(call: Call) {
    const session = sessionRef.current;
    if (!session || ended) return;
    setError(null);
    try {
      let next = session.apply(call);
      next = advance(next);
      snapshot(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function handleUndo(index: number) {
    const session = sessionRef.current;
    if (!session) return;
    try {
      const next = session.undoTo(index);
      snapshot(next);
      setDd(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleShowDd() {
    const deal = dealRef.current;
    if (!deal) return;
    setDdLoading(true);
    setDdError(null);
    try {
      const dealPbn = dealToPbn(deal);
      const result = await solveDd({ key: `${dealPbn}|${dealer}|${vulnerability}`, deal: dealPbn, dealer, vul: vulnerability });
      setDd(result);
    } catch (e) {
      setDdError(e instanceof Error ? e.message : String(e));
    } finally {
      setDdLoading(false);
    }
  }

  async function handleSaveRecord() {
    const session = sessionRef.current;
    if (!session || !specRef.current) return;
    setSaving(true);
    setError(null);
    try {
      const ns = systems.find((s) => s.slug === nsSlug);
      const ew = systems.find((s) => s.slug === ewSlug);
      if (!ns) throw new Error('找不到我方体系');
      const res = await fetch('/api/practice/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode, userSeat, dealer, vulnerability,
          seed: String(specRef.current.seed),
          dealSpec: { ...specRef.current, accept: undefined },
          deal: dealRef.current,
          ns: { systemId: ns.id, version: ns.version, overrides: {} },
          ew: mode === 'with-opponent' && ew ? { systemId: ew.id, version: ew.version, overrides: {} } : null,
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

  const deal = dealRef.current;
  const knowledge = sessionRef.current?.state.knowledge;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="eyebrow">练习设置</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="text-ink-2">模式</span>
            <select className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="no-opponent">无对手（搭档引擎代叫）</option>
              <option value="with-opponent">有敌手（东西体系代叫）</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="text-ink-2">我的座位</span>
            <select className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={userSeat} onChange={(e) => setUserSeat(e.target.value as Seat)}>
              {SEATS.map((s) => <option key={s} value={s}>{s}（{SEAT_LABEL[s]}）</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-ink-2">发牌条件</span>
            <select className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-ink-2">NS 体系</span>
            <select className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={nsSlug} onChange={(e) => setNsSlug(e.target.value)}>
              {systems.map((s) => <option key={s.slug} value={s.slug}>{s.name}{s.isBuiltin ? '（预置）' : ''}</option>)}
            </select>
          </label>
          {mode === 'with-opponent' && (
            <label className="text-sm">
              <span className="text-ink-2">EW 体系</span>
              <select className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={ewSlug} onChange={(e) => setEwSlug(e.target.value)}>
                {systems.map((s) => <option key={s.slug} value={s.slug}>{s.name}{s.isBuiltin ? '（预置）' : ''}</option>)}
              </select>
            </label>
          )}
          <label className="text-sm">
            <span className="text-ink-2">种子（留空随机）</span>
            <input className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="可复现种子" />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className="btn btn-primary btn-sm" onClick={handleStart} disabled={busy || systems.length === 0}>
            {busy ? '发牌中…' : started ? '重新发牌' : '发牌并开始'}
          </button>
          {systems.length === 0 && <span className="text-xs text-ink-2">暂无可用体系</span>}
          <span className="text-xs text-ink-2">规则集为阶段 1 起步版（开叫 / 一阶应叫 / 1NT 应叫 / 简单争叫），未覆盖局面会显式走 fallback。</span>
        </div>
        {error && <div className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}
        {message && <div className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{message}</div>}
      </section>

      {started && deal && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="eyebrow">牌桌 · 你坐 {userSeat}（{SEAT_LABEL[userSeat]}）</div>
            <div className="text-xs text-ink-2">发牌人 {dealer} · 局况 {vulnerability === 'None' ? '双无' : vulnerability}</div>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-surface-2 p-3">
              <div className="text-xs text-ink-2">你的手牌</div>
              <div className="mt-1 font-mono text-base">{formatHand(deal[userSeat])}</div>
            </div>
            <div className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="text-xs text-ink-2">其他座位</div>
              <div className="mt-1 space-y-0.5">
                {SEATS.filter((s) => s !== userSeat).map((s) => (
                  <div key={s}>{s}（{s === 'N' || s === 'S' ? '南北' : '东西'}）：13 张（已隐藏）</div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <div className="eyebrow">叫牌进程</div>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowInference((v) => !v)}>{showInference ? '收起推断面板' : '展开推断面板'}</button>
            </div>
            {calls.length === 0 ? <div className="mt-2 text-sm text-ink-2">等待叫牌…</div> : (
              <ol className="mt-2 space-y-1 text-sm">
                {decisions.map((d, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <span className="w-16 text-ink-3">#{i + 1} {d.seat}</span>
                    <span className="rounded border border-line px-2 py-0.5 font-medium">{callText(d.call)}</span>
                    {d.alert?.required && <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-600" title={d.alert.text}>Alert</span>}
                    {d.mode === 'fallback' && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700">fallback</span>}
                    {d.mode === 'undiscussed' && <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700">未讨论</span>}
                    <span className="text-xs text-ink-2">{d.explain}</span>
                    {i < calls.length && (
                      <button className="ml-auto text-xs text-ink-3 underline hover:text-primary" onClick={() => handleUndo(i)}>撤回至此前</button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {showInference && knowledge && (
            <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <div className="eyebrow">推断面板（按引擎代叫累计）</div>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {SEATS.map((s) => {
                  const k = knowledge.bySeat[s];
                  return (
                    <div key={s}>
                      <div className="font-medium">{s}（{SEAT_LABEL[s]}）</div>
                      {k.shows.length === 0 && k.denies.length === 0 ? <div className="text-xs text-ink-2">暂无约束</div> : (
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {k.shows.map((e, i) => <li key={`s${i}`}>显示：{safeDescribe(e.constraint)}（{e.source}{e.ruleId ? `·${e.ruleId}` : ''}）</li>)}
                          {k.denies.map((e, i) => <li key={`d${i}`}>否认：{safeDescribe(e.constraint)}（{e.source}{e.ruleId ? `·${e.ruleId}` : ''}）</li>)}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!ended ? (
            <div className="mt-4">
              <div className="text-xs text-ink-2">轮到 {turn}（{SEAT_LABEL[turn]}）叫牌{legal.length === 0 ? '（叫牌已结束）' : ''}</div>
              <div className="mt-2 grid gap-1.5">
                {([1, 2, 3, 4, 5, 6, 7] as const).map((level) => (
                  <div key={level} className="flex flex-wrap gap-1.5">
                    {DENOM_ORDER.map((denom) => {
                      const call = `${level}${denom}` as Call;
                      return (
                        <button key={call} className="btn btn-surface btn-sm min-w-[3.4rem]" disabled={!legal.includes(call)} onClick={() => handleCall(call)}>
                          {callText(call)}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {(['P', 'X', 'XX'] as Call[]).map((call) => (
                    <button key={call} className="btn btn-surface btn-sm min-w-[3.4rem]" disabled={!legal.includes(call)} onClick={() => handleCall(call)}>
                      {callText(call)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-line bg-surface-2 p-3">
              <div className="text-sm font-medium">叫牌结束：{contract ? `${contractLabel(contract)} 由 ${contract.declarer} 主打` : '全部 Pass（Pass Out）'}</div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button className="btn btn-primary btn-sm" onClick={handleShowDd} disabled={ddLoading}>{ddLoading ? '计算双明手…' : '查看双明手'}</button>
                {!loggedIn && <span className="text-xs text-ink-2">登录后可保存练习记录与牌局</span>}
                {loggedIn && !savedSessionId && <button className="btn btn-surface btn-sm" onClick={handleSaveRecord} disabled={saving}>{saving ? '保存中…' : '保存练习记录'}</button>}
                {loggedIn && savedSessionId && !savedBoardId && <button className="btn btn-surface btn-sm" onClick={handleSaveBoard} disabled={saving}>保存为牌局</button>}
                {savedBoardId && <Link className="text-sm text-primary underline" href={`/boards/${savedBoardId}`}>查看牌局 #{savedBoardId}</Link>}
              </div>
              {ddError && <div className="mt-2 text-sm text-red-600">双明手计算失败：{ddError}</div>}
              {dd && (
                <div className="mt-3 overflow-x-auto">
                  <table className="text-sm">
                    <thead>
                      <tr><th className="px-2 py-1 text-left">定约</th><th className="px-2 py-1">N</th><th className="px-2 py-1">E</th><th className="px-2 py-1">S</th><th className="px-2 py-1">W</th></tr>
                    </thead>
                    <tbody>
                      {(['S', 'H', 'D', 'C', 'NT'] as const).map((denom, row) => (
                        <tr key={denom}>
                          <td className="px-2 py-1">{denom === 'NT' ? 'NT' : SUIT_SYMBOL[denom]}</td>
                          {[0, 1, 2, 3].map((seatIdx) => <td key={seatIdx} className="px-2 py-1 text-center">{dd.table[row]?.[seatIdx] ?? '—'}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {dd.par && <div className="mt-1 text-xs text-ink-2">Par：NS {dd.par.score > 0 ? `+${dd.par.score}` : dd.par.score} · {dd.par.contracts.join(' / ') || '—'}</div>}
                </div>
              )}
            </div>
          )}
        </section>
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
  denoms.forEach((d, i) => {
    out[d] = {};
    seats.forEach((s, j) => { out[d]![s] = table[i]?.[j] ?? 0; });
  });
  return out;
}
