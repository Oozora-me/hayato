'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff } from 'lucide-react';
import { SEATS, SEAT_NAME } from '@/lib/core/cards';
import type { Seat } from '@/lib/core/types';

interface HandMaskMenuProps {
  /** 当前被遮挡手牌的座位 */
  masked: Seat[];
  onToggle: (seat: Seat) => void;
  onClear: () => void;
}

interface MenuPos {
  left: number;
  top: number;
  openUp: boolean;
}

/** 牌桌上的遮挡手牌按钮 + 弹出菜单（菜单用 fixed 定位挂到 body，避免被牌桌 overflow 裁切） */
export function HandMaskMenu({ masked, onToggle, onClear }: HandMaskMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const hasMasked = masked.length > 0;

  const place = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const panelW = 240;
    const panelH = 224;
    const openUp = rect.bottom + panelH + 12 > window.innerHeight && rect.top > panelH + 12;
    setPos({
      left: Math.max(8, Math.min(rect.right - panelW, window.innerWidth - panelW - 8)),
      top: openUp ? rect.top - 8 : rect.bottom + 8,
      openUp,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target;
      if (!(el instanceof Node)) return;
      if (triggerRef.current?.contains(el) || panelRef.current?.contains(el)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 只关闭菜单，不要顺带退出投屏模式（窗口级 Esc 监听在后面）
      e.stopPropagation();
      e.preventDefault();
      setOpen(false);
    };
    const onViewportChange = () => place();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, place]);

  const triggerTitle = hasMasked
    ? `手牌遮挡中（${masked.join('、')}） · 点击调整要遮挡的玩家`
    : '遮挡玩家手牌（演示时可隐藏指定玩家的牌）';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={hasMasked}
        title={triggerTitle}
        aria-label="遮挡玩家手牌"
        className={`bt-mask-btn ${hasMasked ? 'is-on' : ''}`}
      >
        {hasMasked ? <EyeOff size={14} /> : <Eye size={14} />}
        <span>遮挡{hasMasked ? ` (${masked.length})` : ''}</span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="遮挡玩家手牌"
            style={{
              position: 'fixed',
              left: pos.left,
              top: pos.top,
              transform: pos.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 140,
            }}
            className="w-60 rounded-2xl border border-line bg-surface p-2.5 text-ink shadow-[var(--shadow-float)]"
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
          </div>,
          document.body,
        )}
    </>
  );
}
