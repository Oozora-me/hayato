'use client';

import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { SEATS, SEAT_NAME } from '@/lib/core/cards';
import type { Seat } from '@/lib/core/types';

interface HandMaskMenuProps {
  /** 当前被遮挡手牌的座位 */
  masked: Seat[];
  onToggle: (seat: Seat) => void;
  onClear: () => void;
  /** icon：工作台工具条图标按钮；pill：投屏演示头部带文字按钮 */
  variant?: 'icon' | 'pill';
}

/** 遮挡手牌菜单：演示时可隐藏任意玩家的手牌（如保留明手/庄家给观众猜牌） */
export function HandMaskMenu({ masked, onToggle, onClear, variant = 'icon' }: HandMaskMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hasMasked = masked.length > 0;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target;
      if (el instanceof Node && rootRef.current && !rootRef.current.contains(el)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 只关闭菜单，不要顺带退出投屏模式（窗口级 Esc 监听在后面）
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const triggerTitle = hasMasked
    ? `手牌遮挡中（${masked.join('、')}） · 点击调整要遮挡的玩家`
    : '遮挡玩家手牌（演示时可隐藏指定玩家的牌）';

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={hasMasked}
        title={triggerTitle}
        aria-label="遮挡玩家手牌"
        className={
          variant === 'pill'
            ? `btn btn-sm ${hasMasked ? 'border-gold/55 bg-gold-soft/60 text-gold' : 'btn-surface'}`
            : `inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                hasMasked
                  ? 'border-gold/55 bg-gold-soft/60 text-gold'
                  : 'border-line bg-surface text-ink-2 hover:text-ink'
              }`
        }
      >
        {hasMasked ? <EyeOff size={variant === 'pill' ? 14 : 14} /> : <Eye size={14} />}
        {variant === 'pill' && <span>遮挡{hasMasked ? ` (${masked.length})` : ''}</span>}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="遮挡玩家手牌"
          className="absolute right-0 top-[calc(100%+8px)] z-[130] w-60 rounded-2xl border border-line bg-surface p-2.5 text-ink shadow-[var(--shadow-float)]"
        >
          <div className="px-1 pb-1.5 text-[12px] font-semibold text-ink">遮挡玩家手牌</div>
          <div className="grid grid-cols-2 gap-1.5">
            {SEATS.map((seat) => {
              const on = masked.includes(seat);
              return (
                <button
                  key={seat}
                  type="button"
                  onClick={() => onToggle(seat)}
                  aria-pressed={on}
                  title={on ? `显示 ${seat}（${SEAT_NAME[seat]}家）的手牌` : `遮挡 ${seat}（${SEAT_NAME[seat]}家）的手牌`}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                    on
                      ? 'border-gold/60 bg-gold-soft/60 text-ink'
                      : 'border-line bg-surface-2/40 text-ink-2 hover:border-gold/40 hover:text-ink'
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--felt-2)] font-display text-[13px] font-bold text-[#f6efdd]">
                    {seat}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{SEAT_NAME[seat]}家</span>
                  {on ? <EyeOff size={13} className="shrink-0 text-gold" /> : <Eye size={13} className="shrink-0 text-muted" />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => {
              onClear();
              setOpen(false);
            }}
            aria-disabled={!hasMasked}
            title={hasMasked ? '显示所有玩家的手牌' : '当前没有遮挡的手牌'}
            className={`mt-2 w-full rounded-xl border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              hasMasked
                ? 'border-line bg-surface text-ink-2 hover:border-gold/50 hover:text-ink'
                : 'cursor-not-allowed border-line/60 bg-surface-2/30 text-muted/55'
            }`}
          >
            全部显示
          </button>
          <p className="mt-2 px-1 text-[11px] leading-relaxed text-muted">遮挡只影响当前浏览器显示；演示时可只遮住某位玩家的牌。</p>
        </div>
      )}
    </div>
  );
}
