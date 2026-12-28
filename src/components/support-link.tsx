'use client';

import { useEffect, useState } from 'react';
import { Coffee, Crown, Heart, MessageCircle, X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

const SUPPORT_URL = 'https://afdian.com/a/oozora';
const WECHAT_QR_URL = '/support/wechat-qr.jpg';

/**
 * 赞赏入口：低调的文字链接 + 轻量弹窗，支持 爱发电 与 微信打赏扫码（无平台抽佣）。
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
  const [mode, setMode] = useState<'afdian' | 'wechat'>('afdian');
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
        onClick={() => {
          setMode('afdian');
          setOpen(true);
        }}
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
          <div className="animate-pop flex max-h-[calc(100dvh-2rem)] w-[min(94vw,460px)] flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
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
                Hayato 和桥牌笔记都是免费开放的。如果它们帮到了你，可以请我喝杯咖啡——服务器和域名都靠它续命。
              </p>

              <div className="mt-4 grid grid-cols-2 gap-1 rounded-full border border-line bg-surface-2/50 p-1" role="tablist" aria-label="赞赏方式">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'afdian'}
                  onClick={() => setMode('afdian')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                    mode === 'afdian' ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface hover:text-ink'
                  }`}
                >
                  <Coffee size={13} /> 爱发电
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'wechat'}
                  onClick={() => setMode('wechat')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                    mode === 'wechat' ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface hover:text-ink'
                  }`}
                >
                  <MessageCircle size={13} /> 微信打赏
                </button>
              </div>

              {mode === 'afdian' ? (
                <div className="mt-4 rounded-2xl border border-line bg-surface-2/35 px-4 py-4" role="tabpanel">
                  <p className="text-[13px] leading-relaxed text-ink-2">
                    在爱发电选择支持档位即可，无需添加好友。爱发电会收取约 6% 的平台手续费。
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11.5px] text-muted">支持后请私信或发邮件告知账号，便于开通权益。</span>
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
              ) : (
                <div className="mt-4 rounded-2xl border border-line bg-surface-2/35 px-4 py-4 text-center" role="tabpanel">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={WECHAT_QR_URL}
                    alt="Oozora 的微信打赏收款码"
                    className="mx-auto w-44 max-w-full rounded-xl border border-line bg-white p-2 shadow-sm"
                    loading="lazy"
                    data-support-wechat-qr
                  />
                  <p className="mt-3 text-[12.5px] leading-relaxed text-ink-2">
                    微信扫一扫即可打赏，无需添加好友。微信打赏没有平台抽佣，每一分都用在服务器和域名上。
                  </p>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                    打赏后请私信或发邮件告知站点账号，方便开通充值用户标识。
                  </p>
                </div>
              )}

              <div className="mt-4 rounded-xl border border-gold/30 bg-gold-soft/35 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-2">
                <strong className="font-semibold text-ink">支持后可以获得：</strong>
                <span className="inline-flex items-center gap-1 font-semibold text-gold">
                  <Crown size={12} /> 充值用户标识
                </span>
                —— AI 对话与截图识别解锁 DeepSeek 模型和更高每日额度，并有机会出现在首页赞赏墙（可匿名）。创始版用户仅限最早注册的少量用户，不支持通过打赏获得。
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
                  <Heart size={12.5} className="text-danger" />
                  完全自愿，不影响基础功能
                </span>
                <button type="button" onClick={() => setOpen(false)} className="btn btn-sm btn-ghost">
                  以后再说
                </button>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                不赞赏也完全没关系：把它分享给牌友、或者提一条反馈，同样是很好的支持。
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
