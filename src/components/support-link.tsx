'use client';

import { useEffect, useState } from 'react';
import { Coffee, ExternalLink, Heart, Mail, X } from 'lucide-react';

const SUPPORT_URL =
  process.env.NEXT_PUBLIC_SUPPORT_URL && process.env.NEXT_PUBLIC_SUPPORT_URL.trim()
    ? process.env.NEXT_PUBLIC_SUPPORT_URL.trim()
    : 'https://afdian.com/a/oozora';
const CONTACT_EMAIL = 'oozora_me@163.com';

/**
 * 赞赏入口：低调的文字链接 + 轻量弹层。
 * 不打扰主流程；可在环境变量 NEXT_PUBLIC_SUPPORT_URL 里换成自己的赞赏链接。
 */
export function SupportLink({ className = '', subtle = false }: { className?: string; subtle?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ||
          (subtle
            ? 'inline-flex items-center gap-1 text-[12px] text-muted transition-colors hover:text-gold'
            : 'inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 transition-colors hover:text-gold')
        }
      >
        <Coffee size={subtle ? 12 : 13.5} />
        Buy Oozora a coffee
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Buy Oozora a coffee"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="animate-pop w-[min(92vw,420px)] overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-ink">
                <Coffee size={16} className="text-gold" />
                Buy Oozora a coffee
              </span>
              <button type="button" onClick={() => setOpen(false)} className="btn-icon h-8 w-8 text-muted hover:text-ink" aria-label="关闭">
                <X size={15} />
              </button>
            </div>
            <div className="px-5 py-5">
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                BridgeDeck 和桥牌笔记都是免费开放的，没有广告，也不锁功能。
                如果它们帮到了你——少绕了一点弯路、讲清楚了一副牌——可以请我喝杯咖啡。
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-muted">
                <Heart size={12} className="text-danger" />
                赞赏完全自愿，不影响任何功能；用来付服务器和域名费用。
              </p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className="btn btn-sm btn-primary flex-1 justify-center">
                  <Coffee size={14} /> 去爱发电请一杯
                  <ExternalLink size={12} />
                </a>
                <a
                  href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Buy Oozora a coffee')}`}
                  className="btn btn-sm btn-surface flex-1 justify-center"
                >
                  <Mail size={13} /> 邮件联系我
                </a>
              </div>
              <div className="mt-2.5 text-center text-[11px] text-muted">也可以直接把赞赏截图发到 {CONTACT_EMAIL}，同样谢谢你。</div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
