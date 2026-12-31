'use client';

import { useEffect, useRef, useState } from 'react';

interface TipState {
  text: string;
  left: number;
  top: number;
  placement: 'top' | 'bottom';
}

/**
 * 全局悬浮提示：
 * 接管页面上所有带 title 的元素，在鼠标悬停时以统一风格的浮层显示，避免各浏览器原生 title 提示延迟/不显示的问题。
 * 仅对鼠标指针（pointerType === 'mouse'）且支持 hover 的设备生效，触摸设备点击不弹提示。
 * 悬停期间临时移除原 title 属性，移出（或点击/滚动）时恢复；带 data-no-tooltip 的元素跳过（已有自定义浮层）。
 */
export function GlobalTooltip() {
  const [tip, setTip] = useState<TipState | null>(null);
  const savedRef = useRef<{ el: HTMLElement; title: string } | null>(null);
  const activeRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const restore = () => {
      const saved = savedRef.current;
      if (saved && saved.el.isConnected && !saved.el.hasAttribute('title')) {
        saved.el.setAttribute('title', saved.title);
      }
      savedRef.current = null;
      activeRef.current = null;
    };

    const hide = () => {
      clearTimer();
      restore();
      setTip(null);
    };

    const computePosition = (el: HTMLElement): { left: number; top: number; placement: 'top' | 'bottom' } => {
      const r = el.getBoundingClientRect();
      const maxHalf = Math.min(140, Math.max(60, window.innerWidth / 2 - 12));
      const left = Math.min(window.innerWidth - maxHalf, Math.max(maxHalf, r.left + r.width / 2));
      const fitsAbove = r.top >= 56;
      return fitsAbove
        ? { left, top: r.top - 8, placement: 'top' }
        : { left, top: r.bottom + 8, placement: 'bottom' };
    };

    const show = (el: HTMLElement) => {
      if (activeRef.current === el) return;
      // 切换目标时先恢复上一个元素
      clearTimer();
      restore();
      activeRef.current = el;
      // 短延迟避免鼠标快速划过时提示闪烁
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (!el.isConnected) return;
        const text = (el.getAttribute('title') || '').trim();
        if (!text) return;
        savedRef.current = { el, title: text };
        el.removeAttribute('title');
        setTip({ text, ...computePosition(el) });
      }, 160);
    };

    const onOver = (e: PointerEvent) => {
      // 触摸 / 触控笔不弹悬浮提示，避免手机上点按钮时提示遮挡界面
      if (e.pointerType !== 'mouse') return;
      if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const el = target.closest<HTMLElement>('[title]');
      if (!el) {
        if (activeRef.current && !activeRef.current.contains(target)) hide();
        return;
      }
      if (el.closest('[data-no-tooltip]')) return;
      show(el);
    };

    const onOut = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const active = activeRef.current;
      if (!active) return;
      const related = e.relatedTarget as Node | null;
      if (related && active.contains(related)) return;
      // 指针从按钮移到子元素/自身不隐藏；移到其他元素时由 pointerover 重新接管
      hide();
    };

    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('touchstart', hide, { capture: true, passive: true });
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('touchstart', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('blur', hide);
      clearTimer();
      restore();
    };
  }, []);

  if (!tip) return null;

  return (
    <div
      role="tooltip"
      className={`pointer-events-none fixed z-[200] w-max max-w-[min(280px,calc(100vw-24px))] -translate-x-1/2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-center text-[12px] font-medium leading-snug text-ink shadow-[var(--shadow-float)] ${
        tip.placement === 'top' ? '-translate-y-full' : ''
      }`}
      style={{ left: tip.left, top: tip.top }}
    >
      {tip.text}
      <span
        aria-hidden
        className={`absolute left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 border-line bg-surface ${
          tip.placement === 'top' ? 'top-full -mt-1 border-b border-r' : 'bottom-full -mb-1 border-l border-t'
        }`}
      />
    </div>
  );
}
