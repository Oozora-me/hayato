'use client';

import { useMemo, useState } from 'react';
import { Calculator, ChevronLeft, ChevronRight, EyeOff, Maximize2, MessageSquareText, Minimize2, Play, X } from 'lucide-react';
import { BridgeTable, type TableTrick } from './bridge-table';
import { AuctionPanel } from './auction-panel';
import { DdPanel } from './dd-panel';
import { PlayTransport } from './play-transport';
import { AnalysisStatus } from './analysis-status';
import { BrandMark } from '@/components/site-chrome';
import { SEATS, SUITS } from '@/lib/core/cards';
import { boardNumberOf, resolveContract } from '@/lib/core/board';
import { buildPlayLine, playSeats } from '@/lib/core/play-line';
import { resolveAnalysisMode } from '@/lib/core/analysis-mode';
import { useCandidateResults } from '@/lib/client/use-candidate-results';
import type { Board, Seat } from '@/lib/core/types';
import { assumedContractLabel, type AssumedContract, type DdContractPick } from '@/lib/core/assumed-contract';

interface PresentModeProps {
  board: Board;
  /** 当前出牌线（按出牌先后顺序；推演时为分支线） */
  line: string[];
  trick: TableTrick | null;
  step: number;
  onStepChange: (step: number) => void;
  /** 选择一张候选牌推演 */
  onPickCard: (card: string) => void;
  /** 当前局面下实战记录的下一张牌 */
  recordedNextCard: string | null;
  exploring: boolean;
  /** 已完成墩中庄家方赢得的墩数 */
  declarerTricks?: number;
  /** 已完成的整墩数 */
  completedTricks?: number;
  /** 赛事 · 轮次 等上下文标题 */
  title: string;
  variantLabel: string;
  /** 如 "3 / 30" */
  positionLabel: string;
  onExit: () => void;
  onPrev: () => void;
  onNext: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  /** 分析模式（显示候选牌双明手结果） / 实战模式（只按记录出牌） */
  mode: 'analysis' | 'play';
  onModeChange: (mode: 'analysis' | 'play') => void;
  /** 演示时遮挡手牌的座位 */
  maskedSeats: Seat[];
  onToggleMaskedSeat: (seat: Seat) => void;
  onClearMaskedSeats: () => void;
  /** 当前临时假设定约（从双明手表点击得到） */
  assumedContract: AssumedContract | null;
  onPickDdContract: (pick: DdContractPick) => void;
  onClearAssumedContract: () => void;
}

type PresentTab = 'dd' | 'auction';

/** 投屏演示模式：铺满视口的大牌桌 + 右侧讲解面板 */
export function PresentMode({
  board,
  line,
  trick,
  step,
  onStepChange,
  onPickCard,
  recordedNextCard,
  exploring,
  declarerTricks,
  completedTricks,
  title,
  variantLabel,
  positionLabel,
  onExit,
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  fullscreen,
  onToggleFullscreen,
  mode,
  onModeChange,
  maskedSeats,
  onToggleMaskedSeat,
  onClearMaskedSeats,
  assumedContract,
  onPickDdContract,
  onClearAssumedContract,
}: PresentModeProps) {
  const [tab, setTab] = useState<PresentTab>('dd');
  const boardNo = boardNumberOf(board) || '—';
  const total = line.length;
  const hasPlay = total > 0;
  const visibleLine = useMemo(() => line.slice(0, step), [line, step]);
  const position = useMemo(() => buildPlayLine(board, visibleLine), [board, visibleLine]);
  // 投屏里的分析模式同样不依赖已有出牌记录：只要有发牌即可推演
  const analysisMode = resolveAnalysisMode({
    editing: false,
    presenting: false,
    viewMode: mode,
    board,
    allPlayed: position.allPlayed,
    legalCount: position.legal.length,
  });
  const analysisActive = analysisMode.active;
  /** 任意一家手牌被遮挡时：即使分析模式开启也不展示/不计算双明手结果 */
  const anyMasked = maskedSeats.length > 0;
  const candidateState = useCandidateResults(board, analysisActive && !anyMasked ? position : null, analysisActive && !anyMasked);

  const tableBoard = useMemo<Board>(() => {
    if (!board.hasDeal || visibleLine.length === 0) return board;
    const trump = resolveContract(board).contract?.denom ?? null;
    const seats = playSeats(visibleLine, board.playStart, trump);
    const removed = new Set<string>();
    visibleLine.forEach((card, i) => {
      const seat = seats[i];
      if (seat) removed.add(`${seat}:${card}`);
    });
    if (removed.size === 0) return board;
    const deal = { ...board.deal };
    for (const seat of SEATS) {
      const hand = board.deal[seat];
      const next = { S: [], H: [], D: [], C: [] } as unknown as Board['deal'][Seat];
      for (const suit of SUITS) next[suit] = hand[suit].filter((rank) => !removed.has(`${seat}:${suit}${rank}`));
      deal[seat] = next;
    }
    return { ...board, deal };
  }, [board, visibleLine]);

  const activeSeat = (analysisActive || hasPlay) && !position.allPlayed ? position.toPlay : null;
  const playableCards = position.allPlayed
    ? null
    : mode === 'analysis'
      ? analysisActive
        ? position.legal
        : null
      : hasPlay
        ? recordedNextCard
          ? [recordedNextCard]
          : []
        : null;
  const hintCard = mode === 'play' ? recordedNextCard : null;

  const handleCardPick = (seat: Seat, card: string) => {
    if (position.allPlayed || seat !== position.toPlay) return;
    if (mode === 'play') {
      if (recordedNextCard && card === recordedNextCard) onStepChange(step + 1);
      return;
    }
    if (!analysisActive) return;
    onPickCard(card);
  };

  const tabs: { key: PresentTab; label: string; icon: typeof Calculator }[] = [
    { key: 'dd', label: '双明手', icon: Calculator },
    { key: 'auction', label: '叫牌', icon: MessageSquareText },
  ];

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-bg text-ink">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface/85 px-4 py-2.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark size={30} />
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-ink">
              <span className="font-display text-[17px] font-bold">第 {boardNo} 副</span>
              {variantLabel && (
                <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11.5px] font-medium text-primary">{variantLabel}</span>
              )}
            </div>
            <div className="truncate text-[11.5px] text-muted">{title}</div>
          </div>
        </div>

        {assumedContract && (
          <span className="inline-flex items-center gap-1">
            <span
              className="whitespace-nowrap rounded-full border border-gold/45 bg-gold-soft/60 px-2 py-1 text-[11px] font-medium text-gold"
              title="当前按双明手假设定约推演（仅本页临时生效，不修改牌局数据）"
            >
              假设 {assumedContractLabel(assumedContract)} · {assumedContract.declarer} 主打
            </span>
            <button
              type="button"
              onClick={onClearAssumedContract}
              className="btn btn-sm btn-ghost whitespace-nowrap px-2 text-[12px]"
              title="清除假设定约，恢复牌局原始叫牌与出牌记录"
            >
              恢复原定约
            </button>
          </span>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            className={`btn-icon-bordered h-8 w-8 ${!hasPrev ? 'cursor-not-allowed opacity-40' : ''}`}
            onClick={() => {
              if (hasPrev) onPrev();
            }}
            aria-disabled={!hasPrev}
            title={hasPrev ? '上一副（←）' : '已经是第一副'}
            aria-label="上一副"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="px-1.5 text-[12.5px] text-muted tnum" title="当前牌局 / 本轮牌局总数">
            {positionLabel}
          </span>
          <button
            type="button"
            className={`btn-icon-bordered h-8 w-8 ${!hasNext ? 'cursor-not-allowed opacity-40' : ''}`}
            onClick={() => {
              if (hasNext) onNext();
            }}
            aria-disabled={!hasNext}
            title={hasNext ? '下一副（→）' : '已经是最后一副'}
            aria-label="下一副"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-full border border-line bg-surface p-0.5" role="group" aria-label="演示模式">
            {(['analysis', 'play'] as const).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => onModeChange(m)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
                    active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:text-ink'
                  }`}
                  title={m === 'analysis' ? '分析模式：显示候选牌双明手结果' : '实战模式：只按记录出牌'}
                >
                  {m === 'analysis' ? <Calculator size={12.5} /> : <Play size={12.5} />}
                  {m === 'analysis' ? '分析' : '实战'}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={onToggleFullscreen} className="btn btn-sm btn-surface" title="切换浏览器全屏">
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            {fullscreen ? '退出全屏' : '全屏'}
          </button>
          <button type="button" onClick={onExit} className="btn btn-sm btn-primary" title="退出投屏模式（Esc）">
            <X size={14} /> 退出投屏
          </button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-3 lg:grid-cols-[minmax(0,1.62fr)_minmax(360px,0.82fr)] lg:overflow-hidden lg:p-4">
        <div className="flex min-h-0 min-w-0 flex-col items-center justify-center gap-3">
          <div className="w-full" style={{ maxWidth: 'min(100%, calc((100vh - 270px) * 1.15))' }}>
            <BridgeTable
              board={tableBoard}
              trick={trick}
              activeSeat={activeSeat}
              playableCards={playableCards}
              hintCard={hintCard}
              onPickCard={handleCardPick}
              candidates={analysisActive && !anyMasked ? candidateState.results : null}
              candidatesPending={analysisActive && !anyMasked && candidateState.status === 'solving'}
              declarerTricks={declarerTricks ?? null}
              completedTricks={completedTricks ?? null}
              hiddenSeats={maskedSeats}
              onToggleMaskedSeat={onToggleMaskedSeat}
              onClearMaskedSeats={onClearMaskedSeats}
            />
          </div>
          <div className="w-full space-y-2.5" style={{ maxWidth: 'min(100%, calc((100vh - 270px) * 1.15))' }}>
            {analysisActive && (
              <AnalysisStatus
                masked={anyMasked}
                status={candidateState.status}
                error={candidateState.error}
                exploring={exploring}
                noContract={analysisMode.missingContract}
              />
            )}
            {hasPlay ? (
              <PlayTransport
                total={exploring ? 52 : total}
                step={step}
                onStepChange={onStepChange}
                showSlider
                exploring={exploring}
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-line px-4 py-3 text-center text-[12.5px] text-muted">
                {analysisActive
                  ? '这副牌还没有出牌记录：可直接点击手牌开始推演。'
                  : '这副牌没有出牌记录，适合用于叫牌或双明手讲解。'}
              </div>
            )}
          </div>
          <div className="text-center text-[11.5px] text-muted">
            空格 下一张 · Shift+空格 上一张 · 点击手牌{mode === 'analysis' ? '推演' : '出牌'} · ← → 切换牌局 · Esc 退出投屏
          </div>
        </div>

        <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)]">
          <div className="border-b border-line bg-surface-2/45 px-2 py-2">
            <div
              className="flex items-center gap-0.5 rounded-xl border border-line/80 bg-surface p-0.5 shadow-[inset_0_1px_2px_rgba(60,45,20,0.05)]"
              role="tablist"
              aria-label="牌局信息面板"
            >
              {tabs.map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.key)}
                    className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-medium transition-all ${
                      active
                        ? 'bg-primary text-primary-ink shadow-sm'
                        : 'text-muted hover:bg-surface-2/70 hover:text-ink'
                    }`}
                  >
                    <t.icon size={14} className="shrink-0" />
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {tab === 'dd' && <DdPanel board={board} large masked={anyMasked} onPickContract={anyMasked ? undefined : onPickDdContract} />}
            {tab === 'auction' && <AuctionPanel board={board} large />}
          </div>
        </aside>
      </div>
    </div>
  );
}
