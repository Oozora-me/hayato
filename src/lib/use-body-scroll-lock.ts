'use client';

import { useEffect } from 'react';

interface ScrollLockSnapshot {
  bodyOverflow: string;
  htmlOverflow: string;
  bodyPaddingRight: string;
}

let lockCount = 0;
let snapshot: ScrollLockSnapshot | null = null;

/**
 * 弹窗打开时锁定底层页面滚动（支持多层弹窗叠加，关闭最后一层后恢复）。
 * 同时补偿滚动条宽度，避免桌面端页面发生横向跳动。
 */
export function useBodyScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const body = document.body;
    const html = document.documentElement;
    if (lockCount === 0) {
      snapshot = {
        bodyOverflow: body.style.overflow,
        htmlOverflow: html.style.overflow,
        bodyPaddingRight: body.style.paddingRight,
      };
      const scrollbarWidth = window.innerWidth - html.clientWidth;
      if (scrollbarWidth > 0) {
        const currentPadding = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
      }
      body.style.overflow = 'hidden';
      html.style.overflow = 'hidden';
    }
    lockCount += 1;
    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0 && snapshot) {
        body.style.overflow = snapshot.bodyOverflow;
        html.style.overflow = snapshot.htmlOverflow;
        body.style.paddingRight = snapshot.bodyPaddingRight;
        snapshot = null;
      }
    };
  }, [active]);
}
