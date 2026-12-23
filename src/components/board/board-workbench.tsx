'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Info,
  LoaderCircle,
  MessageSquareText,
  PencilLine,
  Play,
  Presentation,
  Save,
  Sparkles,
} from 'lucide-react';
import { BridgeTable, type TableTrick } from './bridge-table';
import { AuctionPanel } from './auction-panel';
import { PlayPanel } from './play-panel';
import { DdPanel } from './dd-panel';
import { PlayTransport } from './play-transport';
import { BoardEditor } from './board-editor';
import { BoardInfoPanel } from './board-info-panel';
import { PresentMode } from './present-mode';
import { NextCardsBar, type BranchInfo } from './next-cards-bar';
import { AiPanel } from './ai-panel';
import { SEAT_NAME, cardLabel } from '@/lib/core/cards';
import { groupTitle, variantLabel, type WorkbenchContext, type WorkbenchGroup, type WorkbenchVariant } from './types';
import { formatContract } from '@/lib/core/auction';
import { matchupLabel, resolveContract, resolveResult, resolveScore } from '@/lib/core/board';
import { buildPlayLine, playSeats, resolvePlay } from '@/lib/core/play-line';
import { summarizeBoard, type BoardSummaryFields } from '@/lib/core/meta';
import { createEmptyBoard, parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';
import { formatNsScore } from '@/lib/core/scoring';
import type { Board, Seat } from '@/lib/core/types';

type Tab = 'dd' | 'auction' | 'play' | 'info' | 'ai';
/** 实战模式：只按实战记录逐张出牌（不显示双明手候选结果）；分析模式：显示每张候选牌的双明手结果并可推演分支 */
export type ViewMode = 'analysis' | 'play';

interface EditOverlay {
  pbn: string;
  summary: BoardSummaryFields;
}

export interface BoardWorkbenchProps {
  context: WorkbenchContext;
  board: WorkbenchVariant;
  groups: WorkbenchGroup[];
  /** 是否允许编辑（服务端：管理员；本地：始终允许） */
  canEdit?: boolean;
  /** 首次进入即处于编辑状态（后台「编辑」入口） */
  initialEditing?: boolean;
  /** 首次进入即处于投屏模式（路由参数 ?present=1，供跨牌局投屏导航保持状态） */
  initialPresenting?: boolean;
  /** 本地模式：切换牌局（不走路由） */
  onNavigate?: (variant: WorkbenchVariant) => void;
  /** 本地模式：保存编辑后的 PBN */
  onPersist?: (variantId: string, pbn: string) => Promise<void>;
}

const TABS: { key: Tab; label: string; icon: typeof Calculator }[] = [
  { key: 'dd', label: '双明手', icon: Calculator },
  { key: 'auction', label: '叫牌', icon: MessageSquareText },
  { key: 'play', label: '打牌', icon: Play },
  { key: 'info', label: '概览', icon: Info },
  { key: 'ai', label: 'AI 点评', icon: Sparkles },
];

/** 实战模式下替代候选牌条的轻量提示：只显示按记录下一张该出什么牌 */
function PlayNextBar({
  position,
  recordedNextCard,
  step,
  total,
  onAdvance,
  onRestart,
}: {
  position: ReturnType<typeof buildPlayLine>;
  recordedNextCard: string | null;
  step: number;
  total: number;
  onAdvance: () => void;
  onRestart: () => void;
}) {
  if (total === 0) return null;
  const trickNo = Math.floor(position.count / 4) + 1;
  const cardInTrick = (position.count % 4) + 1;
  const done = step >= total;
  return (
    <section className="next-bar" aria-label="实战出牌">
      <div className="next-bar-head">
        <div className="next-bar-title">
          {!done && <span className={`next-turn pos-${position.toPlay}`}>{position.toPlay}</span>}
          <div className="min-w-0">
            <div className="next-bar-line">
              {done ? (
                <strong>实战记录已全部打完</strong>
              ) : (
                <>
                  轮到 <strong>{position.toPlay}</strong>
                  <span className="next-bar-sub">（{SEAT_NAME[position.toPlay]}家）</span>
                  <span className="next-bar-dot">·</span>
                  <span className="next-bar-sub">
                    第 {trickNo} 墩 · 第 {cardInTrick} 张
                  </span>
                </>
              )}
            </div>
            <div className="next-bar-sub2">
              {done
                ? '实战模式只按记录逐张出牌，不显示双明手提示；想比较不同打法可切到「分析模式」。'
                : '实战模式：按牌局记录逐张出牌，不显示双明手候选结果。'}
            </div>
          </div>
        </div>
        <div className="next-bar-side">
          {done ? (
            <button type="button" className="btn btn-sm btn-surface" onClick={onRestart}>
              从头再看
            </button>
          ) : recordedNextCard ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={onAdvance} title="按实战记录打出这一张（空格）">
              打出 {cardLabel(recordedNextCard)}
            </button>
          ) : (
            <span className="next-status">此处没有后续出牌记录</span>
          )}
        </div>
      </div>
    </section>
  );
}

function parseBoard(pbn: string, fallbackNo: number): Board {
  try {
    const { boards } = parsePbn(pbn);
    return boards[0] ?? createEmptyBoard(fallbackNo || 1);
  } catch {
    return createEmptyBoard(fallbackNo || 1);
  }
}

export function BoardWorkbench({
  context,
  board: boardProp,
  groups,
  canEdit = false,
  initialEditing = false,
  initialPresenting = false,
  onNavigate,
  onPersist,
}: BoardWorkbenchProps) {
  const router = useRouter();

  /** 已保存的编辑覆盖层：board id -> 最新 PBN 与摘要 */
  const [edits, setEdits] = useState<Record<string, EditOverlay>>({});
  const [tab, setTab] = useState<Tab>('dd');
  /** 分析模式显示候选牌双明手结果；实战模式只按记录出牌 */
  const [viewMode, setViewMode] = useState<ViewMode>('analysis');
  /** null 表示跟随出牌总数（显示全部） */
  const [step, setStep] = useState<number | null>(initialPresenting ? 0 : null);
  const [editing, setEditing] = useState(initialEditing);
  const [draft, setDraft] = useState<Board | null>(() => (initialEditing ? parseBoard(boardProp.pbn, boardProp.boardNo) : null));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(initialPresenting);
  const [fullscreen, setFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /** 推演分支：非 null 时表示用户选中了一条偏离实战记录（或实战记录之外）的出牌线 */
  const [explore, setExplore] = useState<string[] | null>(null);

  const presentingRef = useRef(initialPresenting);
  /** 投屏中通过路由切换到下一副牌：旧实例卸载时不要清理投屏状态 */
  const presentNavRef = useRef(false);
  const toastTimer = useRef<number | null>(null);
  const prevIdRef = useRef(boardProp.id);

  // ---------- 合并编辑覆盖层 ----------
  const activeVariant = useMemo<WorkbenchVariant>(() => {
    const overlay = edits[boardProp.id];
    return overlay ? { ...boardProp, ...overlay.summary, pbn: overlay.pbn } : boardProp;
  }, [boardProp, edits]);

  const allGroups = useMemo<WorkbenchGroup[]>(() => {
    const merged = groups.map((g) => ({
      boardNo: g.boardNo,
      variants: g.variants.map((v) => {
        const overlay = edits[v.id];
        return overlay ? { ...v, ...overlay.summary, pbn: overlay.pbn } : v;
      }),
    }));
    if (merged.length > 0) return merged;
    return [{ boardNo: boardProp.boardNo, variants: [activeVariant] }];
  }, [groups, edits, boardProp.boardNo, activeVariant]);

  const groupIndex = useMemo(() => {
    const idx = allGroups.findIndex((g) => g.variants.some((v) => v.id === boardProp.id));
    return idx >= 0 ? idx : 0;
  }, [allGroups, boardProp.id]);
  const currentGroup = allGroups[groupIndex] ?? allGroups[0]!;
  const activeInGroup = currentGroup.variants.find((v) => v.id === boardProp.id) ?? activeVariant;
  const currentVariantLabel = variantLabel(activeInGroup);

  const parsedBoard = useMemo(() => parseBoard(activeVariant.pbn, activeVariant.boardNo), [activeVariant.pbn, activeVariant.boardNo]);
  const displayBoard = editing && draft ? draft : parsedBoard;

  /** 实战记录（或编辑草稿）里的出牌线：已按出牌先后顺序解析（兼容固定方位列 + `-` 占位） */
  const recordedLine = useMemo(() => resolvePlay(displayBoard).cards, [displayBoard]);
  /** 当前显示的出牌线：推演时是分支线，否则是实战记录 */
  const activeLine = explore ?? recordedLine;
  const total = activeLine.length;
  const effectiveStep = step === null ? total : Math.max(0, Math.min(step, total));
  const visibleLine = useMemo(() => activeLine.slice(0, effectiveStep), [activeLine, effectiveStep]);

  // ---------- 当前出牌局面（供候选牌推演 / 当前墩显示） ----------
  const position = useMemo(() => buildPlayLine(displayBoard, visibleLine), [displayBoard, visibleLine]);

  /** 推演分支相对实战记录的偏离点 */
  const branchInfo = useMemo<BranchInfo | null>(() => {
    if (!explore) return null;
    let from = 0;
    while (from < explore.length && from < recordedLine.length && explore[from] === recordedLine[from]) from += 1;
    if (from >= explore.length && explore.length <= recordedLine.length) return null;
    return { from, recorded: recordedLine[from] ?? null };
  }, [explore, recordedLine]);

  // ---------- 当前墩（用于牌桌中央叠加显示） ----------
  const tableTrick = useMemo<TableTrick | null>(() => {
    if (effectiveStep <= 0 || total === 0) return null;
    // 普通浏览到末尾时展示定约结果卡；推演时始终显示当前墩
    if (effectiveStep >= total && !explore) return null;
    const lastIdx = effectiveStep - 1;
    const trickStart = Math.floor(lastIdx / 4) * 4;
    const trump = resolveContract(displayBoard).contract?.denom ?? null;
    const seats = playSeats(activeLine.slice(0, lastIdx + 1), displayBoard.playStart, trump);
    const cards: { seat: Seat; card: string }[] = [];
    for (let i = trickStart; i <= lastIdx; i += 1) {
      const card = activeLine[i];
      const seat = seats[i];
      if (card && seat) cards.push({ seat, card });
    }
    if (cards.length === 0) return null;
    return {
      cards,
      trickNo: Math.floor(lastIdx / 4) + 1,
      totalTricks: Math.ceil(total / 4),
      leader: seats[trickStart] ?? displayBoard.playStart,
    };
  }, [activeLine, displayBoard, effectiveStep, explore, total]);

  // ---------- 出牌推进 / 候选牌推演 ----------
  const changeStep = useCallback(
    (next: number) => {
      const target = Math.max(0, Math.min(next, total));
      if (explore) {
        if (target === effectiveStep) return;
        const truncated = explore.slice(0, target);
        const backToRecord =
          truncated.length <= recordedLine.length && truncated.every((c, i) => c === recordedLine[i]);
        setExplore(backToRecord ? null : truncated);
        setStep(target);
        return;
      }
      setStep(target);
    },
    [explore, effectiveStep, total, recordedLine],
  );

  const resetExplore = useCallback(() => {
    setExplore(null);
    setStep((prev) => (prev === null ? null : Math.min(prev, recordedLine.length)));
  }, [recordedLine]);

  const changeViewMode = useCallback((next: ViewMode) => {
    setViewMode(next);
    if (next === 'play') setExplore(null);
    try {
      localStorage.setItem('bd-view-mode', next);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('bd-view-mode');
      if (saved === 'play' || saved === 'analysis') setViewMode(saved);
    } catch {
      /* ignore */
    }
  }, []);

  const pickCard = useCallback(
    (card: string) => {
      if (editing || viewMode === 'play') return;
      const k = effectiveStep;
      if (!explore) {
        if (recordedLine[k] === card) {
          setStep(k + 1);
          return;
        }
        const next = [...recordedLine.slice(0, k), card];
        setExplore(next);
        setStep(next.length);
        return;
      }
      const next = [...explore.slice(0, k), card];
      const backToRecord =
        next.length <= recordedLine.length && next.every((c, i) => c === recordedLine[i]);
      setExplore(backToRecord ? null : next);
      setStep(next.length);
    },
    [editing, viewMode, effectiveStep, explore, recordedLine],
  );

  // 切换到另一副牌 / 保存后牌局内容变化时，退出推演分支
  useEffect(() => {
    setExplore(null);
  }, [parsedBoard]);

  // ---------- 派生导航 ----------
  const findSibling = useCallback(
    (dir: -1 | 1): WorkbenchVariant | null => {
      const target = allGroups[groupIndex + dir];
      if (!target) return null;
      const sameRoom = target.variants.find((v) => v.room && v.room.toLowerCase() === activeVariant.room.toLowerCase());
      return sameRoom ?? target.variants[0] ?? null;
    },
    [allGroups, groupIndex, activeVariant.room],
  );
  const prevVariant = findSibling(-1);
  const nextVariant = findSibling(1);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const selectVariant = useCallback(
    (v: WorkbenchVariant) => {
      if (v.id === boardProp.id) return;
      if (editing && !window.confirm('当前有未保存的修改，确定离开这副牌吗？')) return;
      if (onNavigate) {
        onNavigate(v);
        return;
      }
      const q = context.mode === 'server' && context.tableNo ? `?table=${encodeURIComponent(context.tableNo)}` : '';
      if (presentingRef.current) {
        presentNavRef.current = true;
        const sep = q ? '&' : '?';
        router.push(`/boards/${v.id}${q}${sep}present=1`);
        return;
      }
      router.push(`/boards/${v.id}${q}`);
    },
    [boardProp.id, editing, onNavigate, context.mode, context.tableNo, router],
  );

  const goPrev = useCallback(() => {
    if (prevVariant) selectVariant(prevVariant);
  }, [prevVariant, selectVariant]);

  const goNext = useCallback(() => {
    if (nextVariant) selectVariant(nextVariant);
  }, [nextVariant, selectVariant]);

  const changeTable = (value: string) => {
    if (editing && !window.confirm('当前有未保存的修改，确定切换牌桌吗？')) return;
    const p = new URLSearchParams();
    if (value) p.set('table', value);
    router.push(`/boards/${boardProp.id}${p.toString() ? `?${p}` : ''}`);
  };

  // ---------- 编辑 ----------
  const startEditing = () => {
    if (!canEdit) return;
    setDraft(parseBoard(activeInGroup.pbn, activeInGroup.boardNo));
    setEditing(true);
    setSaveError(null);
    setStep(null);
    setExplore(null);
  };

  const cancelEditing = () => {
    setEditing(false);
    setDraft(null);
    setSaveError(null);
    setExplore(null);
  };

  const saveDraft = async () => {
    if (!draft) return;
    const pbn = serializeBoard(draft);
    setSaving(true);
    setSaveError(null);
    try {
      let savedPbn = pbn;
      if (onPersist) {
        await onPersist(boardProp.id, pbn);
      } else {
        const res = await fetch('/api/admin/boards', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: Number(boardProp.id), pbn }),
        });
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean; pbn?: string; error?: string };
        if (!res.ok || !json.ok) throw new Error(json.error ?? `保存失败（HTTP ${res.status}）`);
        if (typeof json.pbn === 'string' && json.pbn.trim()) savedPbn = json.pbn;
      }
      const savedBoard = parseBoard(savedPbn, draft.tags.Board ? Number(draft.tags.Board) : 0);
      setEdits((prev) => ({
        ...prev,
        [boardProp.id]: { pbn: savedPbn, summary: summarizeBoard(savedBoard) },
      }));
      setEditing(false);
      setDraft(null);
      setStep(null);
      setExplore(null);
      showToast('已保存修改');
      if (!onPersist) router.refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  // ---------- 导出 ----------
  const copyPbn = async () => {
    try {
      await navigator.clipboard.writeText(serializeBoard(displayBoard));
      showToast('已复制当前牌局的 PBN 文本');
    } catch {
      showToast('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const downloadPbn = () => {
    const text = serializeBoard(displayBoard);
    const blob = new Blob([`${text}\n`], { type: 'application/x-pbn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const no = displayBoard.tags.Board ?? String(activeVariant.boardNo || 'x');
    const room = activeInGroup.room ? `-${activeInGroup.room.toLowerCase().replace(/\s+/g, '')}` : '';
    a.href = url;
    a.download = `board-${no}${room}.pbn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已开始下载 PBN 文件');
  };

  // ---------- 投屏 ----------
  /** 把 ?present=1 同步到地址栏（不触发路由刷新，仅让状态可分享 / 刷新保留） */
  const syncPresentUrl = useCallback((on: boolean) => {
    try {
      const url = new URL(window.location.href);
      if (on) url.searchParams.set('present', '1');
      else url.searchParams.delete('present');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* ignore */
    }
  }, []);

  const enterPresent = () => {
    if (editing) {
      showToast('请先保存或取消编辑，再进入投屏演示');
      return;
    }
    setExplore(null);
    if (total > 0) setStep(0);
    setPresenting(true);
    document.documentElement.dataset.present = '1';
    syncPresentUrl(true);
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  };

  const exitPresent = useCallback(() => {
    presentNavRef.current = false;
    setPresenting(false);
    delete document.documentElement.dataset.present;
    syncPresentUrl(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, [syncPresentUrl]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  };

  // ---------- 副作用 ----------
  useEffect(() => {
    presentingRef.current = presenting;
  }, [presenting]);

  // 以 ?present=1 进入（跨牌局投屏导航 / 刷新 / 分享链接）时补齐页面级状态
  useEffect(() => {
    if (!presentingRef.current) return;
    document.documentElement.dataset.present = '1';
    if (document.fullscreenElement) setFullscreen(true);
  }, []);

  // 切换到另一副牌（路由变化或本地切换）时重置临时状态
  useEffect(() => {
    if (prevIdRef.current === boardProp.id) return;
    prevIdRef.current = boardProp.id;
    // 投屏中切到下一副时从第一张牌开始演示；普通浏览时直接显示全部
    setStep(presentingRef.current ? 0 : null);
    setEditing(false);
    setDraft(null);
    setSaveError(null);
    setExplore(null);
  }, [boardProp.id]);

  // 监听全屏变化：用户通过 Esc 退出全屏时一并退出投屏
  useEffect(() => {
    const onFullscreenChange = () => {
      const isFs = Boolean(document.fullscreenElement);
      setFullscreen(isFs);
      if (!isFs && presentingRef.current) {
        presentNavRef.current = false;
        presentingRef.current = false;
        setPresenting(false);
        delete document.documentElement.dataset.present;
        syncPresentUrl(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [syncPresentUrl]);

  // 卸载清理：投屏中路由切换（下一副）时保留投屏状态，交给新实例接管
  useEffect(
    () => () => {
      if (!presentNavRef.current) delete document.documentElement.dataset.present;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  // 键盘快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        if (presentingRef.current) {
          e.preventDefault();
          exitPresent();
        }
        return;
      }
      if (editing) return;

      if (e.code === 'Space') {
        // 焦点在按钮/链接上时交给原生点击，避免一次按键触发两次
        if (target?.closest('button, a, [role="button"], summary')) return;
        e.preventDefault();
        if (total <= 0) return;
        if (e.shiftKey) changeStep(effectiveStep - 1);
        else changeStep(effectiveStep + 1);
        return;
      }
      if (e.key === 'ArrowLeft') {
        if (prevVariant) {
          e.preventDefault();
          selectVariant(prevVariant);
        }
      } else if (e.key === 'ArrowRight') {
        if (nextVariant) {
          e.preventDefault();
          selectVariant(nextVariant);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- 投屏模式 ----------
  if (presenting) {
    const title = [context.collectionTitle, context.stageTitle, context.roundTitle].filter(Boolean).join(' · ');
    return (
      <PresentMode
        board={displayBoard}
        line={activeLine}
        trick={tableTrick}
        step={effectiveStep}
        onStepChange={changeStep}
        onPickCard={pickCard}
        recordedNextCard={explore ? null : (recordedLine[effectiveStep] ?? null)}
        exploring={Boolean(explore)}
        branch={branchInfo}
        onResetExplore={resetExplore}
        title={title}
        variantLabel={currentVariantLabel}
        positionLabel={`${groupIndex + 1} / ${allGroups.length}`}
        onExit={exitPresent}
        onPrev={goPrev}
        onNext={goNext}
        hasPrev={Boolean(prevVariant)}
        hasNext={Boolean(nextVariant)}
        fullscreen={fullscreen}
        onToggleFullscreen={toggleFullscreen}
        mode={viewMode}
        onModeChange={changeViewMode}
      />
    );
  }

  // ---------- 摘要信息 ----------
  const resolved = resolveContract(displayBoard);
  const resultInfo = resolveResult(displayBoard);
  const scoreInfo = resolveScore(displayBoard);
  const matchup = matchupLabel(displayBoard);
  const tableOptions = context.tableOptions ?? [];

  return (
    <div className="container-page py-4">
      {/* 顶部工具条 */}
      <div className="mb-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link href={context.backHref} className="btn btn-sm btn-surface shrink-0">
              <ArrowLeft size={14} />
              {context.backLabel}
            </Link>
            <nav className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-muted">
              <span className="font-semibold text-ink-2">{context.collectionTitle}</span>
              {context.stageTitle && (
                <>
                  <ChevronRight size={13} className="shrink-0 opacity-60" />
                  <span>{context.stageTitle}</span>
                </>
              )}
              {context.roundTitle && (
                <>
                  <ChevronRight size={13} className="shrink-0 opacity-60" />
                  <span>{context.roundTitle}</span>
                </>
              )}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tableOptions.length > 1 && !editing && (
              <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                牌桌
                <select
                  value={context.tableNo ?? ''}
                  onChange={(e) => changeTable(e.target.value)}
                  className="rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] text-ink focus:border-gold focus:outline-none"
                >
                  {tableOptions.map((t) => (
                    <option key={t || 'none'} value={t}>
                      {t ? `第 ${t} 桌` : '未分桌'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" onClick={copyPbn} className="btn btn-sm btn-surface" title="复制当前牌局的 PBN 文本">
              <Copy size={14} /> 复制 PBN
            </button>
            <button type="button" onClick={downloadPbn} className="btn btn-sm btn-surface" title="下载当前牌局 PBN 文件">
              <Download size={14} /> 下载
            </button>
            {canEdit && !editing && (
              <button type="button" onClick={startEditing} className="btn btn-sm btn-surface" title="编辑牌型、叫牌、打牌与标签">
                <PencilLine size={14} /> 编辑牌局
              </button>
            )}
            {!editing && (
              <div className="inline-flex items-center rounded-full border border-line bg-surface p-0.5" role="group" aria-label="查看模式">
                {(['analysis', 'play'] as ViewMode[]).map((m) => {
                  const active = viewMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => changeViewMode(m)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
                        active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:text-ink'
                      }`}
                      title={m === 'analysis' ? '分析模式：显示每张候选牌的双明手结果，可推演不同打法' : '实战模式：只按记录逐张出牌，不显示双明手提示'}
                    >
                      {m === 'analysis' ? <Calculator size={12.5} /> : <Play size={12.5} />}
                      {m === 'analysis' ? '分析模式' : '实战模式'}
                    </button>
                  );
                })}
              </div>
            )}
            {!editing && (
              <button type="button" onClick={enterPresent} className="btn btn-sm btn-primary" title="进入投屏演示模式">
                <Presentation size={15} /> 投屏演示
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-2xl border border-line bg-surface px-2.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="btn-icon-bordered h-8 w-8"
              onClick={goPrev}
              disabled={!prevVariant || editing}
              title="上一副（←）"
              aria-label="上一副"
            >
              <ChevronLeft size={16} />
            </button>
            <div className="px-1.5">
              <span className="font-display text-[17px] font-bold text-ink">{groupTitle(currentGroup.boardNo)}</span>
              <span className="ml-2 text-[12px] text-muted tnum">
                {groupIndex + 1} / {allGroups.length}
              </span>
            </div>
            <button
              type="button"
              className="btn-icon-bordered h-8 w-8"
              onClick={goNext}
              disabled={!nextVariant || editing}
              title="下一副（→）"
              aria-label="下一副"
            >
              <ChevronRight size={16} />
            </button>

            {currentGroup.variants.length > 1 && (
              <>
                <span className="mx-1 hidden h-5 w-px bg-line sm:inline-block" />
                <div className="flex items-center gap-0.5 rounded-full border border-line bg-surface-2/50 p-0.5">
                  {currentGroup.variants.map((v) => {
                    const active = v.id === boardProp.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => selectVariant(v)}
                        disabled={editing && !active}
                        className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                          active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface disabled:opacity-40'
                        }`}
                        title={v.id === boardProp.id ? '当前查看' : '切换到这份记录'}
                      >
                        {variantLabel(v) || '默认记录'}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {resolved.contract && (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-[12.5px] font-semibold text-primary">
                {formatContract(resolved.contract)}
                {resolved.declarer && <span className="font-normal opacity-80">由 {resolved.declarer}</span>}
              </span>
            )}
            {resolved.passedOut && <span className="chip">四家 Pass</span>}
            {resultInfo.tricks !== null && <span className="chip">结果 {resultInfo.tricks} 墩</span>}
            {scoreInfo && (
              <span className="chip tnum" title="得分（南北视角）">
                {formatNsScore(scoreInfo.nsScore)}
              </span>
            )}
            {matchup && (
              <span className="hidden max-w-[280px] truncate text-[12px] text-muted xl:inline" title={matchup}>
                {matchup}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 主区域：牌桌 + 右侧面板 */}
      <div
        className={`grid gap-4 ${editing ? 'lg:grid-cols-[minmax(0,1fr)_minmax(420px,1.05fr)]' : 'lg:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.92fr)]'}`}
      >
        <div className="flex min-w-0 flex-col gap-3">
          <div className="mx-auto flex w-full flex-col gap-3" style={{ maxWidth: 'min(100%, calc((100vh - 210px) * 1.3))' }}>
            <BridgeTable board={displayBoard} trick={tableTrick} />
            {!editing &&
              total > 0 &&
              (viewMode === 'analysis' ? (
                <NextCardsBar
                  board={displayBoard}
                  position={position}
                  recordedNextCard={explore ? null : (recordedLine[effectiveStep] ?? null)}
                  exploring={Boolean(explore)}
                  branch={branchInfo}
                  onPick={pickCard}
                  onReset={resetExplore}
                />
              ) : (
                <PlayNextBar
                  position={position}
                  recordedNextCard={recordedLine[effectiveStep] ?? null}
                  step={effectiveStep}
                  total={total}
                  onAdvance={() => changeStep(effectiveStep + 1)}
                  onRestart={() => changeStep(0)}
                />
              ))}
            {total > 0 && (
              <PlayTransport total={total} step={effectiveStep} onStepChange={changeStep} />
            )}
          </div>
          <div className="hidden text-center text-[11.5px] text-muted lg:block">
            空格 下一张 · Shift+空格 上一张 · ← → 切换牌局{tab === 'dd' ? ' · 双明手结果自动缓存于本机' : ''}
          </div>
        </div>

        {editing ? (
          <aside className="card flex min-h-0 flex-col overflow-hidden p-0 lg:sticky lg:top-[82px] lg:h-[calc(100vh-104px)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-gold-soft/45 px-4 py-2.5">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <PencilLine size={14} className="text-gold" />
                正在编辑牌局
                <span className="font-normal text-muted">左侧牌桌实时预览</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={cancelEditing} disabled={saving} className="btn btn-sm btn-ghost">
                  取消
                </button>
                <button type="button" onClick={saveDraft} disabled={saving} className="btn btn-sm btn-primary">
                  {saving ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Save size={14} />}
                  保存修改
                </button>
              </div>
            </div>
            {saveError && <div className="border-b border-danger/30 bg-danger-soft/50 px-4 py-2 text-[12.5px] text-danger">{saveError}</div>}
            <div className="min-h-0 flex-1 p-4">
              <BoardEditor board={displayBoard} onChange={(b) => setDraft(b)} />
            </div>
          </aside>
        ) : (
          <aside className="card flex min-h-0 flex-col overflow-hidden p-0 lg:sticky lg:top-[82px] lg:h-[calc(100vh-104px)]">
            <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-2 pt-2">
              {TABS.map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-t-lg border-b-2 px-3.5 pb-2.5 pt-1.5 text-[13.5px] font-medium transition-colors ${
                      active ? 'border-gold text-ink' : 'border-transparent text-muted hover:text-ink'
                    }`}
                  >
                    <t.icon size={15} />
                    {t.label}
                  </button>
                );
              })}
              <a
                href="https://www.npmjs.com/package/bridge-dds"
                target="_blank"
                rel="noreferrer"
                className="ml-auto hidden shrink-0 whitespace-nowrap pb-1.5 pr-1 text-[11.5px] text-muted underline decoration-line underline-offset-2 hover:text-primary lg:inline"
                title="双明手引擎：DDS（Double Dummy Solver，Bo Haglund 等）的 WASM 移植 bridge-dds，在本机浏览器内求解；点击查看 npm 包"
              >
                DDS 引擎
              </a>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {tab === 'dd' && <DdPanel board={displayBoard} />}
              {tab === 'auction' && <AuctionPanel board={displayBoard} />}
              {tab === 'play' && (
                <PlayPanel board={displayBoard} line={activeLine} step={effectiveStep} onStepChange={changeStep} />
              )}
              {tab === 'info' && <BoardInfoPanel board={displayBoard} variant={activeInGroup} context={context} />}
              {tab === 'ai' && <AiPanel board={displayBoard} line={activeLine} step={effectiveStep} />}
            </div>
          </aside>
        )}
      </div>

      {toast && (
        <div
          role="status"
          className="animate-pop fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-full px-4 py-2 text-[13px] font-medium shadow-[var(--shadow-float)]"
          style={{ background: 'var(--ink)', color: 'var(--bg)' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
