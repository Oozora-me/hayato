'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CheckCircle2, LoaderCircle, MessageSquareText, Send, X } from 'lucide-react';
import { SupportLink } from './support-link';

/**
 * 右下角反馈入口：低调的悬浮按钮 + 轻量弹层。
 * 反馈写入服务端 feedback 表，管理员可在后台「反馈」标签查看。
 */
export function FeedbackWidget() {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setOpen(false);
    setDone(false);
    setError(null);
  }, [pathname]);

  // 页脚的「反馈与建议」按钮通过全局事件打开面板
  useEffect(() => {
    const onOpen = () => {
      setDone(false);
      setOpen(true);
    };
    window.addEventListener('hayato:open-feedback', onOpen);
    return () => window.removeEventListener('hayato:open-feedback', onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    const t = window.setTimeout(() => textareaRef.current?.focus(), 60);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.clearTimeout(t);
    };
  }, [open, busy]);

  if (pathname.startsWith('/admin')) return null;

  const submit = async () => {
    if (busy) return;
    const text = message.trim();
    if (text.length < 2) {
      setError('写两句话再提交吧');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, contact: contact.trim(), page: pathname }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `提交失败（HTTP ${res.status}）`);
      setDone(true);
      setMessage('');
      setContact('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={panelRef} className="fixed bottom-5 right-4 z-50 flex flex-col items-end gap-2.5 sm:bottom-6 sm:right-6">
      {open && (
        <div
          role="dialog"
          aria-label="意见反馈"
          className="animate-pop w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-float)]"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
              <MessageSquareText size={15} className="text-primary" />
              反馈与建议
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="btn-icon h-7 w-7 text-muted hover:text-ink"
              aria-label="关闭反馈"
              title="关闭反馈"
            >
              <X size={15} />
            </button>
          </div>

          {done ? (
            <div className="flex flex-col items-center gap-2.5 px-5 py-8 text-center">
              <CheckCircle2 size={28} className="text-primary" />
              <div className="text-[14px] font-semibold text-ink">收到了，谢谢你的反馈</div>
              <p className="text-[12.5px] leading-relaxed text-muted">我会尽快看。如果留了联系方式，必要时会回复你。</p>
              <button
                type="button"
                className="btn btn-sm btn-surface mt-1.5"
                onClick={() => {
                  setDone(false);
                  setOpen(false);
                }}
              >
                再写一条
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 p-4">
              <textarea
                ref={textareaRef}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="哪里不好用、哪副牌有疑问、想看什么功能……都可以说"
                className="w-full resize-y rounded-xl border border-line bg-bg/60 px-3 py-2.5 text-[13.5px] leading-relaxed text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
              />
              <input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                maxLength={120}
                placeholder="联系方式（可选，邮箱 / 微信 / 牌友圈昵称）"
                className="w-full rounded-xl border border-line bg-bg/60 px-3 py-2 text-[12.5px] text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
              />
              {error && <div className="text-[12px] leading-relaxed text-danger">{error}</div>}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11.5px] text-muted">当前页面：{pathname}</span>
                <button type="button" onClick={() => void submit()} disabled={busy} className="btn btn-sm btn-primary">
                  {busy ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Send size={13} />}
                  提交
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        <SupportLink floating />
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setDone(false);
          }}
          className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-2 text-[12.5px] font-medium text-ink-2 shadow-[var(--shadow-card)] backdrop-blur transition-all hover:-translate-y-0.5 hover:border-gold/60 hover:text-ink"
          aria-label="打开反馈面板"
        >
          <MessageSquareText size={14} className="text-muted transition-colors group-hover:text-primary" />
          反馈
        </button>
      </div>
    </div>
  );
}
