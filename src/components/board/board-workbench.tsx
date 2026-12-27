'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import {
  ArrowLeft,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Info,
  LoaderCircle,
  MessageSquareText,
  PencilLine,
  Play,
  Presentation,
  Save,
  Sparkles,
  Tag,
} from 'lucide-react';
import { BridgeTable, type TableTrick } from './bridge-table';
import { SelectField } from '@/components/select-field';
import { AuctionPanel } from './auction-panel';
import { DdPanel } from './dd-panel';
import { PlayTransport } from './play-transport';
import { BoardEditor } from './board-editor';
import { BoardInfoPanel } from './board-info-panel';
import { BoardTagsEditorModal } from './board-tags-modal';
import { PresentMode } from './present-mode';
import { AnalysisStatus } from './analysis-status';
import { AiPanel, type ChatItem } from './ai-panel';
import { SEATS, SUITS, cardLabel, nextSeat } from '@/lib/core/cards';
import { groupTitle, variantLabel, type BoardTagOption, type WorkbenchContext, type WorkbenchGroup, type WorkbenchVariant } from './types';
import { resolveContract } from '@/lib/core/board';
import { resolveAnalysisMode } from '@/lib/core/analysis-mode';
import { buildPlayLine, playSeats, resolvePlay } from '@/lib/core/play-line';
import { summarizeBoard, type BoardSummaryFields } from '@/lib/core/meta';
import { useCandidateResults } from '@/lib/client/use-candidate-results';
import { createEmptyBoard, parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';
import {
  applyAssumedContract,
  assumedContractLabel,
  contractFromDdCell,
  type AssumedContract,
  type DdContractPick,
} from '@/lib/core/assumed-contract';
import type { Board, Seat } from '@/lib/core/types';

type Tab = 'dd' | 'auction' | 'info' | 'ai';
/** 实战模式：只按实战记录逐张出牌（不显示双明手候选结果）；分析模式：显示每张候选牌的双明手结果并可推演分支 */
export type ViewMode = 'analysis' | 'play';

interface EditOverlay {
  pbn: string;
  summary: BoardSummaryFields;
}

const EMPTY_AI_MESSAGES: ChatItem[] = [];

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
  /** 当前牌局已选标签 slug */
  initialBoardTags?: string[];
  /** 可选标签目录 */
  tagOptions?: BoardTagOption[];
  /** 是否允许修改标签（服务端按牌集编辑权限判断；本地牌局始终允许） */
  canEditTags?: boolean;
  /** 本地模式：保存标签 */
  onSaveTags?: (variantId: string, tags: string[]) => Promise<void> | void;
}

const EMPTY_TAGS: string[] = [];

const TABS: { key: Tab; label: string; icon: typeof Calculator }[] = [
  { key: 'dd', label: '双明手', icon: Calculator },
  { key: 'auction', label: '叫牌', icon: MessageSquareText },
  { key: 'info', label: '概览', icon: Info },
  { key: 'ai', label: 'AI 点评', icon: Sparkles },
];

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
  initialBoardTags = EMPTY_TAGS,
  tagOptions = [],
  canEditTags = false,
  onSaveTags,
}: BoardWorkbenchProps) {
  const router = useRouter();

  /** 已保存的编辑覆盖层：board id -> 最新 PBN 与摘要 */
  const [edits, setEdits] = useState<Record<string, EditOverlay>>({});
  /** 当前牌局的人工标签（slug 列表），由服务端 / 本地牌库传入 */
  const [boardTags, setBoardTags] = useState<string[]>(initialBoardTags);
  /** 顶部「打标签」与概览「编辑标签」共用的打标签弹窗 */
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('dd');
  /** 分析模式显示候选牌双明手结果；实战模式只按记录出牌；没有出牌记录的牌默认分析模式 */
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    resolvePlay(parseBoard(boardProp.pbn, boardProp.boardNo)).cards.length > 0 ? 'play' : 'analysis',
  );
  /** 实战模式：是否额外显示每张合法牌的双明手结果（只看好不好，不改变只能按记录出牌） */
  const [playHints, setPlayHints] = useState(false);
  /** 分析模式下是否显示双明手结果（默认显示；开关与实战模式的「眼睛」按钮共用同一位置，避免切换模式时按钮跳动） */
  const [analysisHintsVisible, setAnalysisHintsVisible] = useState(true);
  /** 切桌导航中的目标桌号：RSC 返回前先让下拉框停在新选项上，避免弹回旧值闪一下 */
  const [tablePending, setTablePending] = useState<string | null>(null);
  /** null 表示跟随出牌总数（显示全部） */
  const [step, setStep] = useState<number | null>(0);
  const [editing, setEditing] = useState(initialEditing);
  const [draft, setDraft] = useState<Board | null>(() => (initialEditing ? parseBoard(boardProp.pbn, boardProp.boardNo) : null));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(initialPresenting);
  const [fullscreen, setFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  /** 推演分支：非 null 时表示用户选中了一条偏离实战记录（或实战记录之外）的出牌线 */
  const [explore, setExplore] = useState<string[] | null>(null);
  /** 演示时遮挡手牌的座位（保存在当前浏览器，跨牌局保持） */
  const [maskedSeats, setMaskedSeats] = useState<Seat[]>([]);
  /** 从双明手表点击格子得到的临时假设定约（仅本页分析，不修改/导出牌局） */
  const [assumedContract, setAssumedContract] = useState<AssumedContract | null>(null);
  /** AI 点评聊天记录：按牌局 id 保存在工作台层，切换标签不会丢失 */
  const [aiChats, setAiChats] = useState<Record<string, ChatItem[]>>({});
  const aiMessages = aiChats[boardProp.id] ?? EMPTY_AI_MESSAGES;
  const setAiMessages = useCallback(
    (action: SetStateAction<ChatItem[]>) => {
      setAiChats((prev) => {
        const current = prev[boardProp.id] ?? EMPTY_AI_MESSAGES;
        const next = typeof action === 'function' ? action(current) : action;
        return { ...prev, [boardProp.id]: next };
      });
    },
    [boardProp.id],
  );

  const presentingRef = useRef(initialPresenting);
  /** 投屏中通过路由切换到下一副牌：旧实例卸载时不要清理投屏状态 */
  const presentNavRef = useRef(false);
  const toastTimer = useRef<number | null>(null);
  const prevIdRef = useRef(boardProp.id);
  /** 用于让右侧面板高度与牌桌卡片底部对齐（避免两者底边错位） */
  const gridRef = useRef<HTMLDivElement | null>(null);
  const boardCardRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const initialTagsKey = initialBoardTags.join(',');
  useEffect(() => {
    setBoardTags(initialBoardTags);
    // 仅在切换牌局或服务端标签变化时同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardProp.id, initialTagsKey]);

  const saveBoardTags = useCallback(
    async (slugs: string[]) => {
      if (onSaveTags) {
        await onSaveTags(boardProp.id, slugs);
        setBoardTags(slugs);
      } else {
        const res = await fetch(`/api/boards/${boardProp.id}/tags`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tags: slugs }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          tags?: { slug: string }[];
          error?: string;
          message?: string;
        };
        if (!res.ok || !json.ok) throw new Error(json.message ?? json.error ?? `保存标签失败（HTTP ${res.status}）`);
        setBoardTags(Array.isArray(json.tags) ? json.tags.map((t) => t.slug) : slugs);
      }
      showToast('标签已保存');
    },
    [boardProp.id, onSaveTags, showToast],
  );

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
  /** 牌局原始内容（编辑时为草稿，不含临时假设定约）：复制 / 导出 / 编辑使用 */
  const editingBoard = editing && draft ? draft : parsedBoard;
  /** 展示与推演使用的内容：非编辑状态下可临时套用双明手假设定约 */
  const displayBoard = useMemo(
    () => (!editing && assumedContract ? applyAssumedContract(editingBoard, assumedContract) : editingBoard),
    [editing, editingBoard, assumedContract],
  );

  /** 实战记录（或编辑草稿）里的出牌线：已按出牌先后顺序解析（兼容固定方位列 + `-` 占位） */
  const recordedLine = useMemo(() => resolvePlay(displayBoard).cards, [displayBoard]);
  /** 是否有实战打牌记录：没有时隐藏/禁用实战模式并强制使用分析模式 */
  const hasRecordedPlay = recordedLine.length > 0;
  /** 当前显示的出牌线：推演时是分支线，否则是实战记录 */
  const activeLine = explore ?? recordedLine;
  const total = activeLine.length;
  const effectiveStep = step === null ? total : Math.max(0, Math.min(step, total));
  const visibleLine = useMemo(() => activeLine.slice(0, effectiveStep), [activeLine, effectiveStep]);

  // ---------- 当前出牌局面（供候选牌推演 / 当前墩显示） ----------
  const position = useMemo(() => buildPlayLine(displayBoard, visibleLine), [displayBoard, visibleLine]);

  // ---------- 分析模式：手牌上的双明手结果 ----------
  // 只要有发牌即可推演：没有出牌记录（甚至尚未叫牌）也能从首攻起自由出牌
  const analysisMode = useMemo(
    () =>
      resolveAnalysisMode({
        editing,
        presenting,
        viewMode,
        board: displayBoard,
        allPlayed: position.allPlayed,
        legalCount: position.legal.length,
      }),
    [editing, presenting, viewMode, displayBoard, position],
  );
  const analysisActive = analysisMode.active;
  /** 任意一家手牌被遮挡时：不论是否开启分析/双明手提示，一律不展示双明手结果 */
  const anyMasked = maskedSeats.length > 0;
  const analysisHintsActive = analysisActive && analysisHintsVisible;
  // 实战模式开启「双明手提示」时：只读展示当前出牌者每张合法牌的 ±墩结果
  const playHintsActive =
    !editing && !presenting && viewMode === 'play' && playHints && displayBoard.hasDeal && !position.allPlayed && position.legal.length > 0;
  const ddHintsRequested = analysisHintsActive || playHintsActive;
  const showDdHints = ddHintsRequested && !anyMasked;
  const hintPosition = showDdHints ? position : null;
  const hintsOn = viewMode === 'analysis' ? analysisHintsVisible : playHints;
  const candidateState = useCandidateResults(displayBoard, hintPosition, showDdHints);

  /** 当前记录/分支下的下一张牌（实战模式高亮、下一步按钮用） */
  const recordedNextCard = explore ? null : (recordedLine[effectiveStep] ?? null);

  /** 牌桌展示用的牌型：把已经打出的牌从手牌中移除 */
  const tableBoard = useMemo<Board>(() => {
    if (!displayBoard.hasDeal || visibleLine.length === 0) return displayBoard;
    const trump = resolveContract(displayBoard).contract?.denom ?? null;
    const seats = playSeats(visibleLine, displayBoard.playStart, trump);
    const removed = new Set<string>();
    visibleLine.forEach((card, i) => {
      const seat = seats[i];
      if (seat) removed.add(`${seat}:${card}`);
    });
    if (removed.size === 0) return displayBoard;
    const deal = { ...displayBoard.deal };
    for (const seat of SEATS) {
      const hand = displayBoard.deal[seat];
      const next = { S: [], H: [], D: [], C: [] } as unknown as Board['deal'][Seat];
      for (const suit of SUITS) {
        next[suit] = hand[suit].filter((rank) => !removed.has(`${seat}:${suit}${rank}`));
      }
      deal[seat] = next;
    }
    return { ...displayBoard, deal };
  }, [displayBoard, visibleLine]);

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

  const changeViewMode = useCallback(
    (next: ViewMode) => {
      if (next === 'play' && !hasRecordedPlay) {
        showToast('这副牌没有打牌记录，只能使用分析模式');
        return;
      }
      setViewMode(next);
      if (next === 'play') {
        setExplore(null);
        const len = recordedLine.length;
        setStep((prev) => (prev === null ? null : Math.min(prev, len)));
      }
    },
    [recordedLine.length, hasRecordedPlay, showToast],
  );

  const pickCard = useCallback(
    (card: string) => {
      if (editing) return;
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
    [editing, effectiveStep, explore, recordedLine],
  );

  // 切换到另一副牌 / 保存后牌局内容变化时，退出推演分支
  useEffect(() => {
    setExplore(null);
  }, [parsedBoard]);

  // 没有实战打牌记录（例如刚导入还没录打牌、或牌局被清空打牌）时，强制回分析模式
  useEffect(() => {
    if (!hasRecordedPlay && viewMode !== 'analysis') setViewMode('analysis');
  }, [hasRecordedPlay, viewMode]);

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

  /** 点击牌桌上的手牌：分析模式=按候选牌推演；实战模式=按记录出牌 */
  const handleHandPick = useCallback(
    (seat: Seat, card: string) => {
      if (editing) return;
      if (position.allPlayed) {
        if (viewMode === 'analysis') showToast('这副牌已出完，可用「上一张」回退后再推演');
        return;
      }
      if (seat !== position.toPlay) return;
      if (viewMode === 'play') {
        if (!recordedNextCard) {
          showToast(total === 0 ? '这副牌还没有出牌记录：切到「分析模式」可直接推演' : '这里没有后续出牌记录');
          return;
        }
        if (card === recordedNextCard) {
          changeStep(effectiveStep + 1);
          return;
        }
        showToast(`实战模式按记录出牌：下一张是 ${cardLabel(recordedNextCard)}`);
        return;
      }
      if (!analysisActive) return;
      pickCard(card);
    },
    [editing, analysisActive, total, position.allPlayed, position.toPlay, viewMode, recordedNextCard, showToast, changeStep, effectiveStep, pickCard],
  );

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
    if (value === (context.tableNo ?? '')) return;
    // 客户端直接跳到目标牌桌的 board id（服务端已给出映射），避免先请求当前 id 再由服务端 redirect 造成闪屏
    const targetId = context.tableTargets?.[value] ?? boardProp.id;
    const p = new URLSearchParams();
    if (value) p.set('table', value);
    setTablePending(value);
    router.push(`/boards/${targetId}${p.toString() ? `?${p}` : ''}`, { scroll: false });
  };

  // 目标牌桌已加载（context.tableNo 更新或路由切换）后清掉 pending
  useEffect(() => {
    setTablePending(null);
  }, [context.tableNo, boardProp.id]);

  // 预取各牌桌当前牌号的页面，切桌时即时切换不闪
  useEffect(() => {
    if (context.mode !== 'server') return;
    const targets = context.tableTargets ?? {};
    for (const t of context.tableOptions ?? []) {
      const id = targets[t];
      if (id && id !== boardProp.id) router.prefetch(`/boards/${id}?table=${encodeURIComponent(t)}`);
    }
  }, [context.mode, context.tableOptions, context.tableTargets, boardProp.id, router]);

  // 左侧牌桌卡片高度变化（窗口缩放、显示/隐藏状态条等）时同步给右侧面板
  useEffect(() => {
    const card = boardCardRef.current;
    const grid = gridRef.current;
    if (!card || !grid) return;
    const apply = () => {
      const h = card.getBoundingClientRect().height;
      if (h > 0) grid.style.setProperty('--board-card-h', `${Math.round(h)}px`);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(card);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [editing, boardProp.id]);

  // 实战模式双明手提示开关（记住偏好）
  useEffect(() => {
    try {
      setPlayHints(localStorage.getItem('bd-play-hints') === '1');
    } catch {
      /* ignore */
    }
  }, []);

  const toggleHints = () => {
    if (maskedSeats.length > 0) return;
    if (viewMode === 'analysis') {
      setAnalysisHintsVisible((prev) => !prev);
      return;
    }
    setPlayHints((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bd-play-hints', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // ---------- 编辑 ----------
  const startEditing = () => {
    if (!canEdit) return;
    setDraft(parseBoard(activeInGroup.pbn, activeInGroup.boardNo));
    setEditing(true);
    setSaveError(null);
    setStep(0);
    setExplore(null);
    setAssumedContract(null);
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
      if (onPersist) {
        await onPersist(boardProp.id, pbn);
      }
      const savedBoard = parseBoard(pbn, draft.tags.Board ? Number(draft.tags.Board) : 0);
      setEdits((prev) => ({
        ...prev,
        [boardProp.id]: { pbn, summary: summarizeBoard(savedBoard) },
      }));
      setEditing(false);
      setDraft(null);
      setStep(0);
      setExplore(null);
      showToast(onPersist ? '已保存修改' : '已应用本地演示：仅当前页面生效，不写入牌局库');
      if (onPersist) router.refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  /** 撤销本地演示修改，回到牌局库里的原始内容 */
  const resetLocalEdit = () => {
    setEdits((prev) => {
      if (!(boardProp.id in prev)) return prev;
      const next = { ...prev };
      delete next[boardProp.id];
      return next;
    });
    setStep(0);
    setExplore(null);
    showToast('已还原为牌局库内容');
  };

  // ---------- 导出 ----------
  const copyPbn = async () => {
    try {
      await navigator.clipboard.writeText(serializeBoard(editingBoard));
      showToast('已复制当前牌局的 PBN 文本');
    } catch {
      showToast('复制失败，请检查浏览器剪贴板权限');
    }
  };

  const downloadPbn = () => {
    const text = serializeBoard(editingBoard);
    const blob = new Blob([`${text}\n`], { type: 'application/x-pbn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const no = editingBoard.tags.Board ?? String(activeVariant.boardNo || 'x');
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

  /** 双明手表格点击：套用假设定约并从首攻开始分析出牌 */
  const pickDdContract = useCallback(
    (pick: DdContractPick) => {
      if (editing) return;
      setAssumedContract(contractFromDdCell(pick));
      setExplore(null);
      setStep(0);
      setViewMode('analysis');
      showToast(`已按 ${assumedContractLabel(contractFromDdCell(pick))}（${pick.declarer} 主打）开始出牌分析，首攻 ${nextSeat(pick.declarer)}`);
    },
    [editing, showToast],
  );

  const clearAssumedContract = useCallback(() => {
    setAssumedContract(null);
    setExplore(null);
    setStep(0);
    showToast('已恢复牌局原始定约');
  }, [showToast]);

  const enterPresent = () => {
    if (editing) {
      showToast('请先保存或取消编辑，再进入投屏演示');
      return;
    }
    setExplore(null);
    setStep(0);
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
  // 读取/保存手牌遮挡设置（仅本机浏览器，方便演示时持续隐藏某位玩家）
  useEffect(() => {
    try {
      const raw = localStorage.getItem('bd-masked-seats');
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((x): x is Seat => x === 'N' || x === 'E' || x === 'S' || x === 'W');
        if (valid.length) setMaskedSeats(valid);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const toggleMaskedSeat = useCallback((seat: Seat) => {
    setMaskedSeats((prev) => {
      const next = prev.includes(seat) ? prev.filter((s) => s !== seat) : [...prev, seat];
      try {
        localStorage.setItem('bd-masked-seats', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const clearMaskedSeats = useCallback(() => {
    setMaskedSeats([]);
    try {
      localStorage.removeItem('bd-masked-seats');
    } catch {
      /* ignore */
    }
  }, []);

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
    // 切到另一副牌时从头开始（实战/分析都从首张开始）
    setStep(0);
    setEditing(false);
    setDraft(null);
    setSaveError(null);
    setExplore(null);
    setAssumedContract(null);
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
        declarerTricks={position.declarerTricksSoFar}
        completedTricks={position.completedTricks}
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
        maskedSeats={maskedSeats}
        onToggleMaskedSeat={toggleMaskedSeat}
        onClearMaskedSeats={clearMaskedSeats}
        assumedContract={assumedContract}
        onPickDdContract={pickDdContract}
        onClearAssumedContract={clearAssumedContract}
      />
    );
  }

  // ---------- 摘要信息 ----------
  const tableOptions = context.tableOptions ?? [];

  return (
    <div className="container-page py-4">
      {/* 顶部工具条：返回 + 面包屑 + 牌副导航 + 模式/操作，桌面端压成一行 */}
      <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-2 lg:flex-nowrap">
        <Link href={context.backHref} className="btn btn-sm btn-surface shrink-0 px-2.5" title={`返回${context.backLabel}`}>
          <ArrowLeft size={14} />
          <span className="hidden xl:inline">{context.backLabel}</span>
        </Link>
        <nav className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-[13px] text-muted">
          <span className="min-w-0 truncate font-semibold text-ink-2">{context.collectionTitle}</span>
          {context.stageTitle && (
            <>
              <ChevronRight size={13} className="hidden shrink-0 opacity-60 sm:block" />
              <span className="hidden truncate xl:inline">{context.stageTitle}</span>
            </>
          )}
          {context.roundTitle && (
            <>
              <ChevronRight size={13} className="hidden shrink-0 opacity-60 sm:block" />
              <span className="hidden truncate xl:inline">{context.roundTitle}</span>
            </>
          )}
        </nav>

        {/* 牌副导航：只保留 1/11 这类计数（桌面端强制单行，不展示「第 N 副」文字） */}
        <div className="flex shrink-0 items-center gap-0.5" title={groupTitle(currentGroup.boardNo)}>
          <button
            type="button"
            className={`btn-icon-bordered h-7 w-7 ${!prevVariant || editing ? 'cursor-not-allowed opacity-40' : ''}`}
            onClick={() => {
              if (prevVariant && !editing) goPrev();
            }}
            aria-disabled={!prevVariant || editing}
            title={editing ? '编辑中不可切换牌局' : !prevVariant ? '已经是第一副' : '上一副（←）'}
            aria-label="上一副"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="whitespace-nowrap px-1 font-display text-[15px] font-bold text-ink tnum">
            {groupIndex + 1}
            <span className="mx-0.5 text-[12px] font-normal text-muted">/</span>
            <span className="text-[12px] font-normal text-muted">{allGroups.length}</span>
          </span>
          <button
            type="button"
            className={`btn-icon-bordered h-7 w-7 ${!nextVariant || editing ? 'cursor-not-allowed opacity-40' : ''}`}
            onClick={() => {
              if (nextVariant && !editing) goNext();
            }}
            aria-disabled={!nextVariant || editing}
            title={editing ? '编辑中不可切换牌局' : !nextVariant ? '已经是最后一副' : '下一副（→）'}
            aria-label="下一副"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        {currentGroup.variants.length > 1 && (
          <>
            <span className="hidden h-4 w-px shrink-0 bg-line sm:inline-block" />
            <div className="flex shrink-0 items-center gap-0.5 rounded-full border border-line bg-surface-2/50 p-0.5">
              {currentGroup.variants.map((v) => {
                const active = v.id === boardProp.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => selectVariant(v)}
                    disabled={editing && !active}
                    className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors ${
                      active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface disabled:opacity-40'
                    }`}
                    title={v.id === boardProp.id ? '当前查看' : `切换到${variantLabel(v) || '这份记录'}`}
                  >
                    {variantLabel(v) || '默认记录'}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="flex w-full min-w-0 flex-wrap items-center gap-1 sm:w-auto sm:shrink-0 sm:flex-nowrap">
          {tableOptions.length > 1 && !editing && (
            <label className="inline-flex shrink-0 items-center">
              <SelectField
                value={tablePending ?? context.tableNo ?? ''}
                onChange={(e) => changeTable(e.target.value)}
                wrapperClassName="inline-flex items-center"
                className="h-8 rounded-full border border-line bg-surface pl-3 pr-8 text-[12px] text-ink focus:border-gold focus:outline-none"
                aria-label="切换牌桌"
                title="切换牌桌"
              >
                {tableOptions.map((t) => (
                  <option key={t || 'none'} value={t}>
                    {t ? `第 ${t} 桌` : '未分桌'}
                  </option>
                ))}
              </SelectField>
            </label>
          )}
          {!editing && (
            <div className="inline-flex items-center rounded-full border border-line bg-surface p-0.5" role="group" aria-label="查看模式">
              {(['analysis', 'play'] as ViewMode[]).map((m) => {
                const active = viewMode === m;
                const disabled = m === 'play' && !hasRecordedPlay;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      if (!disabled) changeViewMode(m);
                    }}
                    aria-disabled={disabled}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[12px] font-medium transition-colors sm:px-2.5 ${
                      active
                        ? 'bg-primary text-primary-ink shadow-sm'
                        : disabled
                          ? 'cursor-not-allowed text-muted/55'
                          : 'text-ink-2 hover:text-ink'
                    }`}
                    title={
                      disabled
                        ? '这副牌没有实战打牌记录，无法使用实战模式'
                        : m === 'analysis'
                          ? '分析模式：标出每张可出牌的双明手结果，点击手牌即可推演不同打法'
                          : '实战模式：按记录逐张出牌；可另开「双明手提示」看每张牌的结果'
                    }
                  >
                    {m === 'analysis' ? <Calculator size={12.5} /> : <Play size={12.5} />}
                    {m === 'analysis' ? '分析模式' : '实战模式'}
                  </button>
                );
              })}
            </div>
          )}
          {!editing && (
            <button
              type="button"
              onClick={toggleHints}
              aria-disabled={anyMasked}
              aria-pressed={!anyMasked && hintsOn}
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                anyMasked
                  ? 'cursor-not-allowed border-line bg-surface text-muted/55'
                  : hintsOn
                    ? 'border-gold/55 bg-gold-soft/60 text-gold'
                    : 'border-line bg-surface text-ink-2 hover:text-ink'
              }`}
              title={
                anyMasked
                  ? '手牌遮挡中：已隐藏双明手结果，取消遮挡后恢复'
                  : viewMode === 'analysis'
                    ? hintsOn
                      ? '隐藏分析模式下的双明手结果'
                      : '显示分析模式下的双明手结果（每张可出牌的 ±墩）'
                    : hintsOn
                      ? '隐藏实战模式下的双明手结果'
                      : '实战模式下也显示每张合法牌的双明手结果（只看结果，仍按记录出牌）'
              }
              aria-label="双明手结果开关"
            >
              {anyMasked || !hintsOn ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          )}
          {!editing && assumedContract && (
            <span className="inline-flex items-center gap-1">
              <span
                className="whitespace-nowrap rounded-full border border-gold/45 bg-gold-soft/60 px-2 py-1 text-[11px] font-medium text-gold"
                title="当前按双明手假设定约推演（仅本页临时生效，不修改或导出牌局数据）"
              >
                假设 {assumedContractLabel(assumedContract)} · {assumedContract.declarer} 主打
              </span>
              <button
                type="button"
                onClick={clearAssumedContract}
                className="btn btn-sm btn-ghost whitespace-nowrap px-2 text-[12px]"
                title="清除假设定约，恢复牌局原始叫牌与出牌记录"
              >
                恢复原定约
              </button>
            </span>
          )}
          {!editing && edits[boardProp.id] && (
            <span className="inline-flex items-center gap-1">
              <span
                className="whitespace-nowrap rounded-full border border-gold/45 bg-gold-soft/60 px-2 py-1 text-[11px] font-medium text-gold"
                title="编辑改动仅保存在当前页面（本地演示），刷新或离开后恢复为牌局库内容；可导出 PBN 后另行上传"
              >
                本地演示
              </span>
              <button type="button" onClick={resetLocalEdit} className="btn btn-sm btn-ghost whitespace-nowrap px-2 text-[12px]" title="还原为牌局库内容">
                还原
              </button>
            </span>
          )}
          {!editing && (canEditTags || boardTags.length > 0) && (
            <button
              type="button"
              onClick={() => {
                if (canEditTags) {
                  setTagModalOpen(true);
                } else {
                  setTab('info');
                }
              }}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                boardTags.length > 0
                  ? 'border-primary/35 bg-primary-soft text-primary'
                  : 'border-line bg-surface text-ink-2 hover:text-ink'
              }`}
              title={canEditTags ? '给这副牌打标签：标记无将后续进程、单套/多套牌叫牌、坐庄、首攻、防守等典型特征' : '查看这副牌的牌例标签'}
              aria-label={boardTags.length > 0 ? `牌例标签（已选 ${boardTags.length} 个）` : '牌例标签'}
              data-board-tags-button
            >
              <Tag size={13.5} />
              <span>{boardTags.length > 0 ? `标签 ${boardTags.length}` : '打标签'}</span>
            </button>
          )}
          {!editing && (
            <button
              type="button"
              onClick={enterPresent}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink transition-colors hover:bg-primary-hover"
              title="进入投屏演示"
              aria-label="投屏演示"
            >
              <Presentation size={15} />
            </button>
          )}
          {canEdit && !editing && (
            <button
              type="button"
              onClick={startEditing}
              className="btn-icon-bordered h-8 w-8 shrink-0"
              title="编辑牌局：编辑牌型与叫牌（原始打牌记录与标签保持不变）"
              aria-label="编辑牌局"
            >
              <PencilLine size={14.5} />
            </button>
          )}
          <button type="button" onClick={copyPbn} className="btn-icon-bordered h-8 w-8 shrink-0" title="复制当前牌局的 PBN 文本" aria-label="复制 PBN">
            <Copy size={14.5} />
          </button>
          <button type="button" onClick={downloadPbn} className="btn-icon-bordered h-8 w-8 shrink-0" title="下载当前牌局 PBN 文件" aria-label="下载 PBN">
            <Download size={14.5} />
          </button>
        </div>
      </div>

      {/* 主区域：牌桌 + 右侧面板（整体按视口高度收窄并居中，牌桌与侧栏间只留紧凑间距） */}
      <div
        ref={gridRef}
        className={`grid gap-3 ${
          editing
            ? 'lg:grid-cols-[minmax(0,1fr)_minmax(420px,1.05fr)]'
            : 'lg:mx-auto lg:w-full lg:max-w-[calc((100vh_-_190px)*1.15_+_372px)] lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]'
        }`}
      >
        <div className="flex min-w-0 flex-col gap-2">
          {/* 去掉 mx-auto：小高度的宽屏下牌桌受视口高度限制变窄时，仍与左侧工具栏/面包屑对齐 */}
          <div className="flex w-full flex-col gap-3" style={{ maxWidth: 'min(100%, calc((100vh - 190px) * 1.15))' }}>
            <div ref={boardCardRef} className="w-full">
              <BridgeTable
                board={tableBoard}
                trick={tableTrick}
                activeSeat={!editing && (analysisActive || showDdHints || total > 0) && !position.allPlayed ? position.toPlay : null}
                playableCards={
                  editing || position.allPlayed
                    ? null
                    : analysisActive
                      ? position.legal
                      : total > 0
                        ? recordedNextCard
                          ? [recordedNextCard]
                          : []
                        : null
                }
                hintCard={viewMode === 'play' && !editing ? recordedNextCard : null}
                onPickCard={handleHandPick}
                candidates={showDdHints ? candidateState.results : null}
                candidatesPending={showDdHints && candidateState.status === 'solving'}
                candidateCards={showDdHints ? position.legal : null}
                declarerTricks={position.declarerTricksSoFar}
                completedTricks={position.completedTricks}
                hiddenSeats={maskedSeats}
                onToggleMaskedSeat={toggleMaskedSeat}
                onClearMaskedSeats={clearMaskedSeats}
              />
            </div>
            {analysisActive && (
              <AnalysisStatus
                masked={anyMasked}
                status={candidateState.status}
                error={candidateState.error}
                exploring={Boolean(explore)}
                noContract={analysisMode.missingContract}
              />
            )}
            {total > 0 && (
              <PlayTransport
                total={explore ? 52 : total}
                step={effectiveStep}
                onStepChange={changeStep}
                exploring={Boolean(explore)}
              />
            )}
          </div>
          <div className="hidden text-center text-[11.5px] text-muted lg:block">
            空格 下一张 · Shift+空格 上一张 · {viewMode === 'analysis' ? '点击手牌推演' : '点击高亮手牌出牌'} · ← → 切换牌局
          </div>
        </div>

        {editing ? (
          <aside className="card flex min-h-0 flex-col overflow-hidden p-0 lg:sticky lg:top-[82px] lg:h-[calc(100vh-150px)]">
            <div className="border-b border-line bg-gold-soft/45 px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[13px] font-semibold text-ink">
                  <PencilLine size={14} className="text-gold" />
                  正在编辑牌局
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" onClick={cancelEditing} disabled={saving} className="btn btn-sm btn-ghost">
                    取消
                  </button>
                  <button type="button" onClick={saveDraft} disabled={saving} className="btn btn-sm btn-primary">
                    {saving ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Save size={14} />}
                    保存演示
                  </button>
                </div>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">仅编辑牌型与叫牌 · 保存为本地演示，不写入牌局库</p>
            </div>
            {saveError && <div className="border-b border-danger/30 bg-danger-soft/50 px-4 py-2 text-[12.5px] text-danger">{saveError}</div>}
            <div className="min-h-0 flex-1 p-4">
              <BoardEditor board={displayBoard} onChange={(b) => setDraft(b)} />
            </div>
          </aside>
        ) : (
          <aside className="card flex min-h-0 flex-col overflow-hidden p-0 lg:sticky lg:top-[82px] lg:h-[var(--board-card-h,calc(100vh-190px))]">
            <div className="border-b border-line bg-surface-2/45 px-2 py-2">
              <div
                className="flex items-center gap-0.5 rounded-xl border border-line/80 bg-surface p-0.5 shadow-[inset_0_1px_2px_rgba(60,45,20,0.05)]"
                role="tablist"
                aria-label="牌局信息面板"
              >
                {TABS.map((t) => {
                  const active = tab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(t.key)}
                      className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-[12px] font-medium transition-all ${
                        active
                          ? 'bg-primary text-primary-ink shadow-sm'
                          : 'text-muted hover:bg-surface-2/70 hover:text-ink'
                      }`}
                    >
                      <t.icon size={13.5} className="shrink-0" />
                      <span className="truncate">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className={tab === 'ai' ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-4' : 'min-h-0 flex-1 overflow-y-auto p-4'}>
              {tab === 'dd' && <DdPanel board={displayBoard} masked={anyMasked} onPickContract={pickDdContract} />}
              {tab === 'auction' && <AuctionPanel board={displayBoard} />}
              {tab === 'info' && (
                <BoardInfoPanel
                  key={boardProp.id}
                  board={displayBoard}
                  variant={activeInGroup}
                  context={context}
                  assignedTags={boardTags}
                  tagOptions={tagOptions}
                  canEditTags={canEditTags}
                  onEditTags={canEditTags ? () => setTagModalOpen(true) : undefined}
                />
              )}
              {tab === 'ai' && (
                <AiPanel
                  board={displayBoard}
                  line={activeLine}
                  step={effectiveStep}
                  messages={aiMessages}
                  setMessages={setAiMessages}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {tagModalOpen && canEditTags && (
        <BoardTagsEditorModal
          subtitle={context.collectionTitle ? `${context.collectionTitle} · 第 ${displayBoard.tags.Board ?? boardProp.boardNo ?? ''} 副` : undefined}
          selected={boardTags}
          options={tagOptions}
          onSave={saveBoardTags}
          onClose={() => setTagModalOpen(false)}
        />
      )}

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
