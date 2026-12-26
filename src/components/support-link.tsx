'use client';

import { useEffect, useState } from 'react';
import { Coffee, Heart, X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

const SUPPORT_URL = 'https://afdian.com/a/oozora';

/**
 * 赞赏入口：低调的文字链接 + 轻量弹窗，可跳转到爱发电支持。
 */
export function SupportLink({
  className = '',
  subtle = false,
  floating = false,
}: {
  className?: string;
  subtle?: boolean;
  /** 悬浮在页面右下角（与反馈按钮并排）的醒目入口 */
  floating?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useBodyScrollLock(open);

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
          (floating
            ? 'inline-flex h-8 w-8 items-center justify-center rounded-full border border-gold/45 bg-gold-soft/70 text-gold shadow-[var(--shadow-card)] backdrop-blur transition-colors hover:border-gold hover:bg-gold-soft'
            : subtle
              ? 'inline-flex items-center gap-1.5 text-[12.5px] text-muted transition-colors hover:text-gold'
              : 'inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:text-gold')
        }
        title="请 Oozora 喝杯咖啡（支持 Hayato 与桥牌笔记）"
        aria-label="请 Oozora 喝杯咖啡"
      >
        <Coffee size={floating ? 14 : subtle ? 13.5 : 15} className={floating ? 'text-gold' : undefined} />
        {!floating && 'Buy Oozora a coffee'}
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
          <div className="animate-pop flex max-h-[calc(100dvh-2rem)] w-[min(92vw,420px)] flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
              <span className="inline-flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Coffee size={17} className="text-gold" />
                Buy Oozora a coffee
              </span>
              <button type="button" onClick={() => setOpen(false)} className="btn-icon h-8 w-8 text-muted hover:text-ink" aria-label="关闭" title="关闭">
                <X size={15} />
              </button>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5">
              <p className="font-display text-[19px] font-bold leading-snug text-ink">谢谢你啊，这杯咖啡我记下了。</p>
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink-2">
                Hayato 和桥牌笔记都是免费开放的。如果它们帮到了你，可以到爱发电请我喝杯咖啡——服务器和域名都靠它续命。
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">
                不赞赏也完全没关系：把它分享给牌友、或者提一条反馈，同样是很好的支持。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                  <Heart size={12.5} className="text-danger" />
                  完全自愿，不影响任何功能
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setOpen(false)} className="btn btn-sm btn-ghost">
                    以后再说
                  </button>
                  <a
                    href={SUPPORT_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-primary"
                    onClick={() => setOpen(false)}
                  >
                    去爱发电 <span aria-hidden="true">↗</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
