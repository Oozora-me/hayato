'use client';

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ListRestart, SkipForward } from 'lucide-react';
interface PlayTransportProps {
  /** 实际已记录的出牌张数（已按出牌顺序排列） */
  total: number;
  step: number;
  onStepChange: (step: number) => void;
  /** 是否显示进度滑块（投屏模式用） */
  showSlider?: boolean;
  /** 推演分支中：后续出牌需直接在牌桌手牌上选择，前进按钮停用 */
  exploring?: boolean;
}

/** 牌桌下方的紧凑出牌控制条：回到开始 / 上一墩 / 上一张 / 下一张 / 下一墩 / 显示全部 */
export function PlayTransport({ total, step, onStepChange, showSlider = false, exploring = false }: PlayTransportProps) {
  if (total === 0) return null;
  const clamped = Math.max(0, Math.min(step, total));
  const trickNo = Math.floor(clamped / 4) + 1;
  const totalTricks = Math.ceil(total / 4);
  const label = exploring
    ? `推演中 · 第 ${Math.floor(clamped / 4) + 1} 墩 · 第 ${(clamped % 4) + 1} 张`
    : clamped === 0
      ? '尚未出牌'
      : clamped >= total
        ? '本副已全部打完'
        : `第 ${Math.floor(clamped / 4) + 1} 墩 · 第 ${(clamped % 4) + 1} 张`;
  const prevTrick = Math.max(0, Math.floor((clamped - 1) / 4) * 4);
  const nextTrick = Math.min(total, (Math.floor(clamped / 4) + 1) * 4);

  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          className="btn-icon-bordered h-9 w-9 shrink-0"
          onClick={() => onStepChange(0)}
          disabled={clamped === 0}
          title="回到开始"
          aria-label="回到开始"
        >
          <ListRestart size={15} />
        </button>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-0.5 rounded-full border border-line bg-surface px-2.5 text-[12.5px] font-medium text-ink-2 transition-colors hover:border-gold hover:text-ink disabled:pointer-events-none disabled:opacity-35"
          onClick={() => onStepChange(prevTrick)}
          disabled={clamped === 0 || prevTrick === clamped}
          title="上一墩"
          aria-label="上一墩"
        >
          <ChevronsLeft size={15} />
          上一墩
        </button>
        <button
          type="button"
          className="btn-icon-bordered h-9 w-9 shrink-0"
          onClick={() => onStepChange(clamped - 1)}
          disabled={clamped === 0}
          title="上一张（Shift + 空格）"
          aria-label="上一张"
        >
          <ChevronLeft size={17} />
        </button>
        <div className="min-w-[110px] flex-1 px-1 text-center">
          <div className="truncate text-[13.5px] font-semibold text-ink">{label}</div>
          <div className="text-[11.5px] text-muted tnum">
            已出 {clamped} / {total} 张 · 第 {Math.min(trickNo, totalTricks)} / {totalTricks} 墩
          </div>
        </div>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-primary-ink transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-40"
          onClick={() => onStepChange(clamped + 1)}
          disabled={exploring || clamped >= total}
          title={exploring ? '推演中：点击牌桌上的手牌继续出牌' : '下一张（空格）'}
        >
          下一张
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-0.5 rounded-full border border-line bg-surface px-2.5 text-[12.5px] font-medium text-ink-2 transition-colors hover:border-gold hover:text-ink disabled:pointer-events-none disabled:opacity-35"
          onClick={() => onStepChange(nextTrick)}
          disabled={exploring || clamped >= total || nextTrick === clamped}
          title="下一墩"
          aria-label="下一墩"
        >
          下一墩
          <ChevronsRight size={15} />
        </button>
        <button
          type="button"
          className="btn-icon-bordered h-9 w-9 shrink-0"
          onClick={() => onStepChange(total)}
          disabled={exploring || clamped >= total}
          title="显示全部"
          aria-label="显示全部"
        >
          <SkipForward size={15} />
        </button>
      </div>
      {showSlider && (
        <input
          type="range"
          min={0}
          max={total}
          value={clamped}
          onChange={(e) => onStepChange(Number(e.target.value))}
          className="mt-2.5 w-full accent-[var(--primary)]"
          aria-label="出牌进度"
        />
      )}
    </div>
  );
}
