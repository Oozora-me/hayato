'use client';

import { useEffect, useState } from 'react';
import { Coffee, Heart, X } from 'lucide-react';

const CONTACT_EMAIL = 'oozora_me@163.com';

/**
 * 赞赏入口：低调的文字链接 + 轻量弹窗（不接收款页）。
 * 点击只是表达感谢的提示，不引导任何付款。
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
            ? 'inline-flex items-center gap-1.5 text-[12.5px] text-muted transition-colors hover:text-gold'
            : 'inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-2 transition-colors hover:text-gold')
        }
      >
        <Coffee size={subtle ? 13.5 : 15} />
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
              <span className="inline-flex items-center gap-2 text-[14.5px] font-semibold text-ink">
                <Coffee size={17} className="text-gold" />
                Buy Oozora a coffee
              </span>
              <button type="button" onClick={() => setOpen(false)} className="btn-icon h-8 w-8 text-muted hover:text-ink" aria-label="关闭">
                <X size={15} />
              </button>
            </div>
            <div className="px-5 py-5">
              <p className="font-display text-[19px] font-bold leading-snug text-ink">谢谢你啊，这杯咖啡我记下了。</p>
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink-2">
                BridgeDeck 和桥牌笔记都是免费开放的，目前还没有开通赞赏收款——不过你的心意我收到了。
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">
                如果它们帮到了你，把它分享给牌友、或者提一条反馈，就是最好的支持；想交流的话也欢迎发邮件到{' '}
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-ink-2 underline decoration-line underline-offset-2 hover:text-primary">
                  {CONTACT_EMAIL}
                </a>
                。
              </p>
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                  <Heart size={12.5} className="text-danger" />
                  完全自愿，不影响任何功能
                </span>
                <button type="button" onClick={() => setOpen(false)} className="btn btn-sm btn-primary">
                  好嘞
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
