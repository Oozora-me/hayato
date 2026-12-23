'use client';

import { ChevronLeft, ChevronRight, ListRestart, SkipForward } from 'lucide-react';
interface PlayTransportProps {
  /** 实际已记录的出牌张数（已按出牌顺序排列） */
  total: number;
  step: number;
  onStepChange: (step: number) => void;
  /** 是否显示进度滑块（投屏模式用） */
  showSlider?: boolean;
}

/** 牌桌下方的紧凑出牌控制条：上一张 / 下一张 / 回到开始 / 显示全部 */
export function PlayTransport({ total, step, onStepChange, showSlider = false }: PlayTransportProps) {
  if (total === 0) return null;
  const clamped = Math.max(0, Math.min(step, total));
  const label =
    clamped === 0 ? '尚未出牌' : `第 ${Math.floor((clamped - 1) / 4) + 1} 墩 · 第 ${((clamped - 1) % 4) + 1} 张`;

  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2.5">
      <div className="flex items-center gap-2">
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
          className="btn-icon-bordered h-9 w-9 shrink-0"
          onClick={() => onStepChange(clamped - 1)}
          disabled={clamped === 0}
          title="上一张（Shift + 空格）"
          aria-label="上一张"
        >
          <ChevronLeft size={17} />
        </button>
        <div className="min-w-0 flex-1 px-1 text-center sm:text-left">
          <div className="truncate text-[13.5px] font-semibold text-ink">{label}</div>
          <div className="text-[11.5px] text-muted tnum">
            已出 {clamped} / {total} 张 · 空格逐张演示
          </div>
        </div>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-primary-ink transition-colors hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-40"
          onClick={() => onStepChange(clamped + 1)}
          disabled={clamped >= total}
          title="下一张（空格）"
        >
          下一张
          <ChevronRight size={16} />
        </button>
        <button
          type="button"
          className="btn-icon-bordered h-9 w-9 shrink-0"
          onClick={() => onStepChange(total)}
          disabled={clamped >= total}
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
