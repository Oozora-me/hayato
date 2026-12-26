'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CalendarDays, Sparkles, X } from 'lucide-react';
import { CHANGELOG, CURRENT_VERSION, type ChangelogEntry } from '@/lib/changelog';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

const SEEN_KEY = 'hayato:changelog-seen';
export const OPEN_CHANGELOG_EVENT = 'hayato:open-changelog';

function ChangelogBody({ entry }: { entry: ChangelogEntry }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full bg-gold-soft/70 px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.1em] text-gold">
          {entry.version}
        </span>
        <span className="inline-flex items-center gap-1 text-[11.5px] text-muted">
          <CalendarDays size={12} /> {entry.date}
        </span>
      </div>
      <h2 className="mt-2 font-display text-[25px] font-bold leading-tight tracking-tight text-ink sm:text-[28px]">{entry.title}</h2>
      <p className="mt-2 rounded-xl border border-gold/25 bg-gold-soft/35 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">{entry.summary}</p>
      <div className="mt-4 space-y-4">
        {entry.groups.map((group) => (
          <section key={group.title}>
            <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.1em] text-muted">{group.title}</h3>
            <ul className="mt-2 space-y-1.5">
              {group.items.map((item) => (
                <li key={item} className="flex items-start gap-2 text-[13px] leading-relaxed text-ink-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/** 更新日志弹窗：首次访问新版本自动弹出一次；页脚「更新日志」可随时重新打开 */
export function ChangelogDialog() {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const latest = CHANGELOG[0];

  useEffect(() => {
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(SEEN_KEY);
    } catch {
      /* ignore */
    }
    if (seen === CURRENT_VERSION) return;
    // 管理后台不自动打扰（可手动点页脚打开）
    if (pathname.startsWith('/admin')) return;
    const timer = window.setTimeout(() => {
      try {
        if (localStorage.getItem(SEEN_KEY) === CURRENT_VERSION) return;
      } catch {
        /* ignore */
      }
      setOpen(true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useBodyScrollLock(open);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_CHANGELOG_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_CHANGELOG_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || !latest) return null;

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, CURRENT_VERSION);
    } catch {
      /* ignore */
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="更新日志"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="animate-pop relative flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]"
        data-changelog-panel
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-7">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-gold">
            <Sparkles size={15} />
            Hayato 更新日志
          </div>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted transition-colors hover:border-gold/50 hover:text-gold"
            aria-label="关闭更新日志"
            title="关闭更新日志（Esc）"
          >
            <X size={15} />
          </button>
        </div>
        <div className="mt-4 min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-7 sm:pb-6" data-changelog-scroll>
          {CHANGELOG.slice(0, 3).map((entry, i) => (
            <div key={entry.version} className={i > 0 ? 'border-t border-line pt-5' : ''}>
              <ChangelogBody entry={entry} />
            </div>
          ))}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-7">
          <span className="text-[11.5px] text-muted">当前版本 {CURRENT_VERSION} · 有新版本时会自动提示更新内容</span>
          <button type="button" onClick={close} className="btn btn-sm btn-primary px-4">
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
