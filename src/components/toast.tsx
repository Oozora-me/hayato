'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastState {
  id: number;
  kind: ToastKind;
  content: ReactNode;
}

/** 轻量全局反馈：show 显式指定时长；默认 2.8 秒自动关闭，错误也可复用 */
export function useToast(defaultDuration = 2800) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimer();
    setToast(null);
  }, [clearTimer]);

  const show = useCallback(
    (content: ReactNode, options?: { kind?: ToastKind; duration?: number }) => {
      clearTimer();
      setToast({ id: Date.now(), kind: options?.kind ?? 'success', content });
      const duration = options?.duration ?? defaultDuration;
      if (duration > 0) {
        timerRef.current = window.setTimeout(() => {
          setToast(null);
          timerRef.current = null;
        }, duration);
      }
    },
    [clearTimer, defaultDuration],
  );

  useEffect(() => clearTimer, [clearTimer]);

  return { toast, show, dismiss };
}

/** 固定底部悬浮提示，z-index 高于普通弹窗（含截图识别/更新日志） */
export function ToastViewport({ toast, onDismiss }: { toast: ToastState | null; onDismiss: () => void }) {
  if (!toast) return null;
  const Icon = toast.kind === 'success' ? CircleCheck : toast.kind === 'error' ? TriangleAlert : Info;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[150] flex justify-center px-4" aria-live="polite" aria-atomic="true">
      <div
        role="status"
        data-toast={toast.kind}
        className={`animate-pop pointer-events-auto flex max-w-[min(94vw,620px)] items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-[13px] font-medium leading-snug shadow-[var(--shadow-float)] ${
          toast.kind === 'error' ? 'border-danger/40 bg-danger text-white' : 'border-primary/30 bg-ink text-bg'
        }`}
      >
        <Icon size={15} className="shrink-0 opacity-90" />
        <div className="min-w-0 flex-1 [&_a]:inline-flex [&_a]:items-center [&_a]:gap-0.5 [&_a]:font-semibold [&_a]:text-gold [&_a]:underline [&_a]:underline-offset-2">
          {toast.content}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
          aria-label="关闭提示"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}
