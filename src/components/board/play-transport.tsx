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
  const totalTricks = Math.ceil(total / 4);
  const currentTrick = Math.min(Math.floor(clamped / 4) + 1, totalTricks);
  const cardInTrick = (clamped % 4) + 1;
  const prevTrick = Math.max(0, Math.floor((clamped - 1) / 4) * 4);
  const nextTrick = Math.min(total, (Math.floor(clamped / 4) + 1) * 4);
  // 不用原生 disabled：禁用按钮在浏览器里不会弹出 title 悬浮提示；改用 aria-disabled + 点击守卫
  const resetOff = clamped === 0;
  const prevTrickOff = clamped === 0 || prevTrick === clamped;
  const prevOff = clamped === 0;
  const nextOff = exploring || clamped >= total;
  const nextTrickOff = exploring || clamped >= total || nextTrick === clamped;
  const showAllOff = exploring || clamped >= total;

  return (
    <div className="rounded-2xl border border-line bg-surface px-2.5 py-2 sm:px-3 sm:py-2.5">
      {/* 手机：上一行显示进度文案，下一行左右两组按钮；桌面：全部一行 */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 sm:flex-nowrap sm:gap-2">
        <div className="order-2 flex shrink-0 items-center gap-1.5 sm:order-none sm:gap-2">
          <button
            type="button"
            className={`btn-icon-bordered h-9 w-9 shrink-0 ${resetOff ? 'cursor-not-allowed opacity-35' : ''}`}
            onClick={() => {
              if (!resetOff) onStepChange(0);
            }}
            aria-disabled={resetOff}
            title={resetOff ? '已经在开头了' : '回到开始'}
            aria-label="回到开始"
          >
            <ListRestart size={15} />
          </button>
          <button
            type="button"
            className={`inline-flex h-9 w-9 items-center justify-center gap-0.5 rounded-full border border-line bg-surface text-[12.5px] font-medium text-ink-2 transition-colors sm:w-auto sm:px-2.5 ${
              prevTrickOff ? 'cursor-not-allowed opacity-35' : 'hover:border-gold hover:text-ink'
            }`}
            onClick={() => {
              if (!prevTrickOff) onStepChange(prevTrick);
            }}
            aria-disabled={prevTrickOff}
            title={prevTrickOff ? '已经是第一墩' : '上一墩'}
            aria-label="上一墩"
          >
            <ChevronsLeft size={15} />
            <span className="hidden sm:inline">上一墩</span>
          </button>
          <button
            type="button"
            className={`btn-icon-bordered h-9 w-9 shrink-0 ${prevOff ? 'cursor-not-allowed opacity-35' : ''}`}
            onClick={() => {
              if (!prevOff) onStepChange(clamped - 1);
            }}
            aria-disabled={prevOff}
            title={prevOff ? '已经是第一张' : '上一张（Shift + 空格）'}
            aria-label="上一张"
          >
            <ChevronLeft size={17} />
          </button>
        </div>

        <div className="order-1 w-full min-w-0 truncate px-1 text-center text-[12.5px] text-ink-2 sm:order-none sm:min-w-[120px] sm:flex-1 sm:text-[13px]">
          {exploring && <span className="mr-1.5 font-medium text-gold">推演中</span>}
          <span className="whitespace-nowrap">
            第 <strong className="tnum font-display text-[15px] font-bold text-ink">{currentTrick}</strong>/{totalTricks} 墩
          </span>
          <span className="mx-1.5 text-muted/55">·</span>
          <span className="whitespace-nowrap">
            <strong className="tnum font-display text-[15px] font-bold text-ink">{clamped}</strong>/{total} 张
          </span>
          {exploring && <span className="ml-1.5 hidden text-[11.5px] text-muted sm:inline">（当前第 {cardInTrick} 张）</span>}
          {!exploring && clamped >= total && <span className="ml-1.5 text-[11.5px] text-muted">已出完</span>}
        </div>

        <div className="order-3 ml-auto flex shrink-0 items-center gap-1.5 sm:order-none sm:gap-2">
          <button
            type="button"
            className={`inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-primary-ink transition-colors ${
              nextOff ? 'cursor-not-allowed opacity-40' : 'hover:bg-primary-hover'
            }`}
            onClick={() => {
              if (!nextOff) onStepChange(clamped + 1);
            }}
            aria-disabled={nextOff}
            title={exploring ? '推演中：点击牌桌上的手牌继续出牌' : clamped >= total ? '已经出完所有牌' : '下一张（空格）'}
          >
            下一张
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            className={`inline-flex h-9 w-9 items-center justify-center gap-0.5 rounded-full border border-line bg-surface text-[12.5px] font-medium text-ink-2 transition-colors sm:w-auto sm:px-2.5 ${
              nextTrickOff ? 'cursor-not-allowed opacity-35' : 'hover:border-gold hover:text-ink'
            }`}
            onClick={() => {
              if (!nextTrickOff) onStepChange(nextTrick);
            }}
            aria-disabled={nextTrickOff}
            title={exploring ? '推演中不可跳过' : clamped >= total ? '已经出完所有牌' : nextTrick === clamped ? '已经是最后一墩' : '下一墩'}
            aria-label="下一墩"
          >
            <span className="hidden sm:inline">下一墩</span>
            <ChevronsRight size={15} />
          </button>
          <button
            type="button"
            className={`btn-icon-bordered h-9 w-9 shrink-0 ${showAllOff ? 'cursor-not-allowed opacity-35' : ''}`}
            onClick={() => {
              if (!showAllOff) onStepChange(total);
            }}
            aria-disabled={showAllOff}
            title={showAllOff ? '已经显示全部' : '显示全部'}
            aria-label="显示全部"
          >
            <SkipForward size={15} />
          </button>
        </div>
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
