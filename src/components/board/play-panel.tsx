'use client';

import { useEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, ListRestart, SkipBack, SkipForward } from 'lucide-react';
import { RED_SUITS, RANK_LABEL, SEAT_ENGLISH, SUIT_SYMBOL, nextSeat } from '@/lib/core/cards';
import { resolveContract, trickWinnerIndex } from '@/lib/core/board';
import { playSeats, resolvePlay } from '@/lib/core/play-line';
import type { Board, Denom, Seat, Suit } from '@/lib/core/types';

interface PlayPanelProps {
  board: Board;
  /** 出牌序列（按出牌先后顺序）；不传时自动解析 board.play */
  line?: string[];
  step: number;
  onStepChange: (step: number) => void;
  large?: boolean;
}

interface DisplayTrick {
  number: number;
  leader: Seat;
  cards: { seat: Seat; card: string | null; index: number }[];
  winner: Seat | null;
}

function buildTricks(
  board: Board,
  line: string[],
): { tricks: DisplayTrick[]; trump: Denom | null; declarerSideNS: boolean | null } {
  const resolved = resolveContract(board);
  const trump: Denom | null = resolved.contract?.denom ?? null;
  const declarer = resolved.declarer;
  const declarerSideNS = declarer ? declarer === 'N' || declarer === 'S' : null;

  // 每墩由上一墩赢家领出：按出牌顺序（line）逐墩推算实际出牌方位
  const seats = playSeats(line, board.playStart, trump);
  const tricks: DisplayTrick[] = [];
  for (let i = 0; i < line.length; i += 4) {
    const slice = line.slice(i, i + 4);
    const leader = seats[i] ?? board.playStart;
    const cards = slice.map((card, j) => ({
      seat: seats[i + j] ?? nextSeat(leader, j),
      card,
      index: i + j,
    }));
    let winner: Seat | null = null;
    if (cards.length === 4) {
      const winnerIdx = trickWinnerIndex(slice, trump);
      if (winnerIdx !== null) winner = cards[winnerIdx]!.seat;
    }
    tricks.push({ number: Math.floor(i / 4) + 1, leader, cards, winner });
  }
  return { tricks, trump, declarerSideNS };
}

function CardChip({ card }: { card: string | null }) {
  if (!card) return <span className="text-muted/60">—</span>;
  const suit = card[0] as Suit;
  const rank = card[1]!;
  return (
    <span className={`tnum inline-flex items-baseline gap-0.5 font-semibold leading-none ${RED_SUITS.has(suit) ? 'text-suit-red' : 'text-suit-black'}`}>
      {RANK_LABEL[rank as keyof typeof RANK_LABEL]}
      <span className="text-[0.86em]">{SUIT_SYMBOL[suit]}</span>
    </span>
  );
}

export function PlayPanel({ board, line, step, onStepChange, large = false }: PlayPanelProps) {
  const fullLine = useMemo(() => line ?? resolvePlay(board).cards, [line, board]);
  const { tricks, declarerSideNS } = useMemo(() => buildTricks(board, fullLine), [board, fullLine]);
  const total = fullLine.length;
  const clamped = Math.max(0, Math.min(step, total));
  const activeTrickIndex = clamped === 0 ? -1 : Math.floor((clamped - 1) / 4);
  const activeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeRef.current) activeRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeTrickIndex]);

  if (total === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
          <SkipForward size={20} />
        </span>
        <div>
          <div className="text-sm font-medium text-ink">暂无出牌记录</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">可以点击「编辑牌局 → 打牌」逐张录入出牌，或在投屏模式下用空格键逐张演示。</p>
        </div>
      </div>
    );
  }

  // 已揭示的完整墩统计
  let revealedTricks = 0;
  let declarerTricks = 0;
  for (const trick of tricks) {
    const complete = trick.cards.length === 4 && trick.cards.every((c) => c.card !== null && c.index < clamped);
    if (!complete || !trick.winner || declarerSideNS === null) continue;
    revealedTricks += 1;
    const winnerNS = trick.winner === 'N' || trick.winner === 'S';
    if (winnerNS === declarerSideNS) declarerTricks += 1;
  }

  const stepLabel = clamped === 0 ? '尚未开始' : `第 ${Math.floor((clamped - 1) / 4) + 1} 墩 · 第 ${((clamped - 1) % 4) + 1} 张`;
  // 不用原生 disabled：禁用按钮在浏览器里不会弹出 title 悬浮提示；改用 aria-disabled + 点击守卫
  const resetOff = clamped === 0;
  const prevOff = clamped === 0;
  const nextOff = clamped >= total;

  return (
    <div className="space-y-3.5">
      <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[13px] text-ink-2">
            <span className="font-semibold text-ink">{stepLabel}</span>
            <span className="ml-2 text-muted">
              已出 {clamped}/{total} 张
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={`btn-icon-bordered h-8 w-8 ${resetOff ? 'cursor-not-allowed opacity-35' : ''}`}
              onClick={() => {
                if (!resetOff) onStepChange(0);
              }}
              aria-disabled={resetOff}
              title={resetOff ? '已经在开头了' : '回到开始'}
            >
              <ListRestart size={15} />
            </button>
            <button
              type="button"
              className={`btn-icon-bordered h-8 w-8 ${prevOff ? 'cursor-not-allowed opacity-35' : ''}`}
              onClick={() => {
                if (!prevOff) onStepChange(clamped - 1);
              }}
              aria-disabled={prevOff}
              title={prevOff ? '已经是第一张' : '上一张（Shift + 空格）'}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className={`btn-icon-bordered h-8 w-8 ${nextOff ? 'cursor-not-allowed opacity-35' : ''}`}
              onClick={() => {
                if (!nextOff) onStepChange(clamped + 1);
              }}
              aria-disabled={nextOff}
              title={nextOff ? '已经出完所有牌' : '下一张（空格）'}
            >
              <ChevronRight size={16} />
            </button>
            <button
              type="button"
              className={`btn-icon-bordered h-8 w-8 ${nextOff ? 'cursor-not-allowed opacity-35' : ''}`}
              onClick={() => {
                if (!nextOff) onStepChange(total);
              }}
              aria-disabled={nextOff}
              title={nextOff ? '已经显示全部' : '显示全部'}
            >
              <SkipForward size={15} />
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={total}
          value={clamped}
          onChange={(e) => onStepChange(Number(e.target.value))}
          className="mt-3 w-full accent-[var(--primary)]"
          aria-label="出牌进度"
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
          <span>首攻 {board.playStart}</span>
          {declarerSideNS !== null && (
            <span>
              庄家方 <strong className="text-ink">{declarerTricks}</strong> · 防守方{' '}
              <strong className="text-ink">{revealedTricks - declarerTricks}</strong>
            </span>
          )}
          <span className="hidden sm:inline">快捷键：空格下一张 · Shift+空格 上一张</span>
        </div>
      </div>

      <div className={`scroll-area max-h-[420px] space-y-1.5 pr-1 ${large ? 'max-h-[calc(100vh-340px)]' : ''}`}>
        {tricks.map((trick, ti) => {
          const isActive = ti === activeTrickIndex;
          const visible = trick.cards.filter((c) => c.index < clamped);
          return (
            <div
              key={trick.number}
              ref={isActive ? activeRef : undefined}
              onClick={() => onStepChange(trick.cards[trick.cards.length - 1]!.index + 1)}
              className={`cursor-pointer rounded-xl border px-3 py-2 transition-colors ${
                isActive ? 'border-gold/60 bg-gold-soft/40' : 'border-transparent hover:border-line hover:bg-surface-2/60'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-14 shrink-0 text-[11px] font-semibold uppercase tracking-[0.1em] ${isActive ? 'text-gold' : 'text-muted'}`}>
                  第 {trick.number} 墩
                </span>
                <div className="grid flex-1 grid-cols-4 gap-1">
                  {trick.cards.map((c) => {
                    const shown = c.index < clamped;
                    const isLast = c.index === clamped - 1;
                    return (
                      <div
                        key={c.index}
                        className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-all ${
                          shown ? 'bg-surface shadow-[0_1px_0_rgba(0,0,0,0.04)]' : 'bg-surface-2/40 opacity-45'
                        } ${isLast ? 'ring-1 ring-gold/60' : 'border border-line/70'} ${large ? 'text-[17px]' : 'text-[14.5px]'}`}
                      >
                        <span className="w-4 shrink-0 text-[10.5px] font-semibold text-muted">{c.seat}</span>
                        {shown ? <CardChip card={c.card} /> : <span className="text-muted/40">·</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
              {trick.cards.length === 4 && trick.cards.every((c) => c.index < clamped) && (
                <div className="mt-1.5 flex items-center gap-2 pl-14 text-[12px]">
                  {trick.winner ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary"
                      title={`${trick.winner} · ${SEAT_ENGLISH[trick.winner]}`}
                    >
                      赢家 {SEAT_ENGLISH[trick.winner]}
                    </span>
                  ) : (
                    <span className="text-muted">未判定赢家</span>
                  )}
                  {visible.length < 4 && <span className="text-muted">（占位）</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
