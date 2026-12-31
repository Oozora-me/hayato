'use client';

import { MessageSquareText } from 'lucide-react';
import { SupportLink } from './support-link';

/**
 * 支持与反馈引导：说明 Hayato 为个人维护的免费工具，并提供「反馈与建议」与打赏两个入口。
 * 无边框、排版克制，用于首页底部（与打赏墙左右并排）。
 */
export function SupportCallout({ className = '' }: { className?: string }) {
  return (
    <div data-support-callout className={className}>
      <p className="font-display text-[17px] font-bold leading-snug text-ink">Hayato 是个人维护的免费工具</p>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        欢迎把问题、错漏或想加的功能告诉我；如果 Hayato 帮到了你，也可以请 Oozora 喝杯咖啡，支持它持续更新。
      </p>
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12.5px] lg:justify-start">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('hayato:open-feedback'))}
          className="inline-flex items-center gap-1.5 text-ink-2 underline decoration-line underline-offset-4 transition-colors hover:text-primary hover:decoration-primary"
        >
          <MessageSquareText size={13.5} />
          反馈与建议
        </button>
        <SupportLink className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 underline decoration-gold/40 underline-offset-4 transition-colors hover:text-gold hover:decoration-gold" />
      </div>
    </div>
  );
}
