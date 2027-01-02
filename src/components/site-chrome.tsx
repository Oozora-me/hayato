'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BookOpen, Crown, FolderOpen, GraduationCap, Layers, LogIn, Menu, Moon, Sun, Tag, Trophy, House, Settings2, UserRound, X } from 'lucide-react';
import { CURRENT_VERSION } from '@/lib/changelog';

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id="bd-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a6a50" />
          <stop offset="1" stopColor="#0a3527" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#bd-mark)" />
      <rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="#e6c27a" strokeOpacity="0.55" strokeWidth="1.2" />
      <path
        d="M32 11c-8 9.5-19 12.5-19 24 0 7.4 5.6 11.4 11.4 11.4 2.8 0 5-1.4 6.2-3.6-.9 5.6-3.9 9.4-7.6 13.2h18c-3.7-3.8-6.7-7.6-7.6-13.2 1.2 2.2 3.4 3.6 6.2 3.6C45.4 46.4 51 42.4 51 35c0-11.5-11-14.5-19-24z"
        fill="#f7f1e2"
      />
      <circle cx="32" cy="32" r="3.2" fill="#c8923a" />
    </svg>
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group inline-flex items-center gap-2.5">
      <BrandMark size={compact ? 30 : 36} />
      <span className="flex flex-col leading-none">
        <span className="font-display text-[19px] font-bold tracking-tight text-ink transition-colors group-hover:text-primary">
          Hayato
        </span>
        {!compact && <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.22em] text-muted">桥牌牌谱工作台</span>}
      </span>
    </Link>
  );
}

const NAV = [
  { href: '/', label: '首页', icon: House, match: (p: string) => p === '/' },
  { href: '/spaces', label: '空间', icon: Layers, match: (p: string) => p.startsWith('/spaces') },
  { href: '/events', label: '赛事存档', icon: Trophy, match: (p: string) => p.startsWith('/events') || p.startsWith('/rounds') || p.startsWith('/boards') },
  { href: '/tags', label: '标签', icon: Tag, match: (p: string) => p.startsWith('/tags') },
  { href: '/practice', label: '练习场', icon: GraduationCap, match: (p: string) => p.startsWith('/practice') },
  { href: '/systems', label: '体系', icon: BookOpen, match: (p: string) => p.startsWith('/systems') },
  { href: '/library', label: '本地牌库', icon: FolderOpen, match: (p: string) => p.startsWith('/library') || p.startsWith('/local') },
  { href: '/admin', label: '管理后台', icon: Settings2, match: (p: string) => p.startsWith('/admin') },
];

export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  }, []);

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('bd-theme', next);
    } catch {
      /* ignore */
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className={`btn-icon ${className}`}
      aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
      title={theme === 'dark' ? '浅色主题' : '深色主题'}
    >
      {mounted && theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

export interface HeaderUser {
  id: number;
  username: string;
  displayName: string;
  role: 'user' | 'admin';
  status?: 'pending' | 'active' | 'disabled';
  tier?: 'normal' | 'vip';
  isFounder?: boolean;
}

export function SiteHeader({ user = null, isAdmin = false, pendingUserCount = 0 }: { user?: HeaderUser | null; isAdmin?: boolean; pendingUserCount?: number }) {
  const pathname = usePathname() || '/';
  const [open, setOpen] = useState(false);
  const items = NAV.filter((item) => item.href !== '/admin' || isAdmin);
  const initial = (user?.displayName || user?.username || '?').slice(0, 1).toUpperCase();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-line/80" style={{ background: 'color-mix(in srgb, var(--bg) 82%, transparent)', backdropFilter: 'blur(16px)' }}>
      <div className="container-page flex h-[66px] items-center justify-between gap-4">
        <Brand />

        <nav className="hidden items-center gap-1 rounded-full border border-line bg-surface/70 p-1 shadow-[0_1px_0_rgba(255,255,255,0.04)] md:flex">
          {items.map((item) => {
            const active = item.match(pathname);
            const showPendingBadge = item.href === '/admin' && pendingUserCount > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={showPendingBadge ? `管理后台（${pendingUserCount} 位用户待审核）` : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-all duration-200 ${
                  active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                }`}
              >
                <item.icon size={15} strokeWidth={active ? 2.2 : 1.9} />
                {item.label}
                {showPendingBadge && (
                  <span
                    data-pending-badge
                    aria-hidden="true"
                    className="tnum inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white"
                  >
                    {pendingUserCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          {user ? (
            <Link
              href="/me"
              className="hidden items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pl-1 pr-3 text-[12.5px] font-medium text-ink-2 transition-colors hover:border-gold/50 hover:text-ink sm:inline-flex"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[12px] font-bold text-primary-ink">{initial}</span>
              <span className="max-w-24 truncate">{user.displayName}</span>
              {user.isFounder && <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary">创始版</span>}
              {!user.isFounder && user.tier === 'vip' && (
                <span
                  className="inline-flex items-center gap-0.5 rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold"
                  data-vip-badge
                >
                  <Crown size={10} /> 充值
                </span>
              )}
              {user.status === 'pending' && <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold">待审核</span>}
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink sm:inline-flex"
              >
                <LogIn size={14} /> 登录
              </Link>
              <Link
                href="/register"
                className="hidden items-center gap-1 rounded-full border border-gold/45 bg-gold-soft/45 px-2.5 py-1.5 text-[13px] font-semibold text-ink-2 transition-colors hover:border-gold hover:text-gold sm:inline-flex"
              >
                <UserRound size={14} /> 注册
              </Link>
            </>
          )}
          <ThemeToggle />
          <button
            type="button"
            className="btn-icon md:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? '关闭导航菜单' : '打开导航菜单'}
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-line bg-bg md:hidden">
          <nav className="container-page grid gap-1 py-3">
            {items.map((item) => {
              const active = item.match(pathname);
              const showPendingBadge = item.href === '/admin' && pendingUserCount > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={showPendingBadge ? `管理后台（${pendingUserCount} 位用户待审核）` : undefined}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium ${
                    active ? 'bg-primary text-primary-ink' : 'text-ink-2 hover:bg-surface-2'
                  }`}
                >
                  <item.icon size={16} />
                  {item.label}
                  {showPendingBadge && (
                    <span
                      data-pending-badge
                      aria-hidden="true"
                      className="tnum ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white"
                    >
                      {pendingUserCount}
                    </span>
                  )}
                </Link>
              );
            })}
            <div className="mt-2 flex items-center gap-2 border-t border-line pt-3">
              {user ? (
                <Link href="/me" className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-2 hover:bg-surface-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-[12px] font-bold text-primary-ink">{initial}</span>
                  个人中心 · {user.displayName}
                </Link>
              ) : (
                <>
                  <Link href="/login" className="btn btn-sm btn-surface flex-1 justify-center">
                    <LogIn size={14} /> 登录
                  </Link>
                  <Link href="/register" className="btn btn-sm btn-primary flex-1 justify-center">
                    <UserRound size={14} /> 注册
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

export function SiteFooter({ isAdmin = false }: { isAdmin?: boolean }) {
  return (
    <footer className="mt-16 border-t border-line bg-surface-2/40">
      <div className="container-page py-10">
        <div className="grid gap-8 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <Brand />
          <p className="mt-3 max-w-sm text-[13px] leading-relaxed text-muted">
            PBN 解析与编辑、双明手分析、赛事牌谱存档与投屏演示 —— 为桥牌复盘和教学准备的一站式牌谱工作台。
          </p>
          <dl className="mt-4 max-w-sm space-y-1.5 text-[12px] leading-relaxed">
            <div className="flex gap-2">
              <dt className="w-[5.25em] shrink-0 text-muted/70">牌谱来源</dt>
              <dd className="text-ink-2">USBF / WBF / ACBL 公开档案</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[5.25em] shrink-0 text-muted/70">双明手引擎</dt>
              <dd className="text-ink-2">
                DDS（Double Dummy Solver）· WASM 移植{' '}
                <a
                  href="https://www.npmjs.com/package/bridge-dds"
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-line underline-offset-2 hover:text-primary"
                >
                  bridge-dds
                </a>
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[5.25em] shrink-0 text-muted/70">技术栈</dt>
              <dd className="text-ink-2">Next.js · SQLite · 浏览器内求解</dd>
            </div>
          </dl>
        </div>
        <div>
          <div className="eyebrow">探索</div>
          <ul className="mt-3.5 space-y-2 text-[13px] text-ink-2">
            <li><Link href="/spaces" className="hover:text-primary">空间</Link></li>
            <li><Link href="/events" className="hover:text-primary">赛事存档</Link></li>
            <li><Link href="/library" className="hover:text-primary">导入我的 PBN</Link></li>
            <li><Link href="/practice" className="hover:text-primary">练习场</Link></li>
            <li><Link href="/systems" className="hover:text-primary">叫牌体系</Link></li>
          </ul>
        </div>
        <div>
          <div className="eyebrow">Oozora</div>
          <ul className="mt-3.5 space-y-2 text-[13px] text-ink-2">
            <li><a href="https://www.oozora.top/" className="hover:text-primary">个人主页</a></li>
            <li><a href="https://www.oozora.top/md/" className="hover:text-primary">桥牌笔记</a></li>
            <li><a href="https://github.com/Oozora-me/hayato" className="hover:text-primary">GitHub 仓库</a></li>
            <li>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event('hayato:open-changelog'))}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
                aria-label="查看更新日志"
              >
                更新日志
                <span className="text-[11px] tabular-nums text-muted/70">{CURRENT_VERSION}</span>
              </button>
            </li>
            {isAdmin && <li><Link href="/admin" className="hover:text-primary">管理后台</Link></li>}
          </ul>
        </div>
        </div>
      </div>
      <div className="border-t border-line/70">
        <div className="container-page flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 pb-16 pt-4 text-[12px] text-muted sm:py-4">
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noreferrer"
            className="text-muted/75 transition-colors hover:text-primary"
            data-beian
          >
            皖ICP备2025094591号-2
          </a>
          <span aria-hidden="true" className="text-muted/35">
            |
          </span>
          <span>© {new Date().getFullYear()} Hayato · 桥牌牌谱工作台</span>
        </div>
      </div>
    </footer>
  );
}
