'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, LoaderCircle, MousePointerClick, RefreshCw, Users } from 'lucide-react';

interface DailyPoint {
  date: string;
  views: number;
  visitors: number;
}

interface UserActivity {
  userId: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  tier: 'normal' | 'vip';
  isFounder: boolean;
  views: number;
  activeDays: number;
  lastActiveAt: string;
  topPath: string;
}

interface RecentView {
  path: string;
  referrer: string;
  createdAt: string;
  user: { id: number; username: string; displayName: string; role: 'admin' | 'user' } | null;
}

interface AnalyticsReport {
  days: number;
  generatedAt: string;
  totals: { views: number; visitors: number };
  today: { views: number; visitors: number; loggedInViews: number; activeUsers: number };
  range: { views: number; visitors: number; loggedInViews: number; activeUsers: number };
  daily: DailyPoint[];
  topPaths: { path: string; views: number; visitors: number }[];
  referrers: { source: string; views: number }[];
  users: UserActivity[];
  recent: RecentView[];
}

function fmtTime(raw: string): string {
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function refHost(referrer: string): string {
  if (!referrer) return '直接访问';
  try {
    return new URL(referrer).host;
  } catch {
    return referrer.slice(0, 40);
  }
}

/** 管理后台「访问统计」标签：PV/UV、日趋势、热门页面、来源与最近访问 */
export function AdminAnalytics() {
  const [days, setDays] = useState<7 | 30>(7);
  const [data, setData] = useState<AnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (range: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics?days=${range}`, { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as Partial<AnalyticsReport> & { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      setData(json as AnalyticsReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  if (loading && !data) {
    return (
      <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
        <LoaderCircle size={15} className="animate-spin-slow" />
        正在加载访问统计…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
        {error}
        <button type="button" onClick={() => void load(days)} className="ml-2 underline underline-offset-2">
          重试
        </button>
      </div>
    );
  }

  if (!data) return null;

  const maxViews = Math.max(1, ...data.daily.map((d) => d.views));
  const maxPath = Math.max(1, ...data.topPaths.map((p) => p.views));
  const maxRef = Math.max(1, ...data.referrers.map((r) => r.views));
  const hasData = data.totals.views > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] text-muted">页面访问埋点（仅统计站点页面，不含 /admin；登录用户记录账号，匿名访客按 IP+UA 每日匿名去重，不保存原始 IP）</div>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 rounded-full border border-line bg-surface p-0.5">
            {([7, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                  days === d ? 'bg-primary text-primary-ink' : 'text-muted hover:text-ink'
                }`}
              >
                近 {d} 天
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load(days)} className="btn btn-sm btn-surface" disabled={loading} title="刷新访问统计">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />}
            刷新
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <Eye size={13} /> 今日浏览量 PV
          </div>
          <div className="mt-1.5 font-display text-[28px] font-bold leading-none text-ink tnum">{data.today.views}</div>
          <div className="mt-1.5 text-[11.5px] text-muted">
            今日访客 UV {data.today.visitors} · 登录用户浏览 {data.today.loggedInViews} 次 · 活跃 {data.today.activeUsers} 人
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <MousePointerClick size={13} /> 近 {days} 天浏览量 PV
          </div>
          <div className="mt-1.5 font-display text-[28px] font-bold leading-none text-ink tnum">{data.range.views}</div>
          <div className="mt-1.5 text-[11.5px] text-muted">日均 {Math.round(data.range.views / days)} 次 · 登录用户浏览 {data.range.loggedInViews} 次</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <Users size={13} /> 近 {days} 天访客 UV
          </div>
          <div className="mt-1.5 font-display text-[28px] font-bold leading-none text-ink tnum">{data.range.visitors}</div>
          <div className="mt-1.5 text-[11.5px] text-muted">活跃登录用户 {data.range.activeUsers} 人 · 匿名访客按 IP+UA 每日去重</div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <Eye size={13} /> 累计浏览量
          </div>
          <div className="mt-1.5 font-display text-[28px] font-bold leading-none text-ink tnum">{data.totals.views}</div>
          <div className="mt-1.5 text-[11.5px] text-muted">累计访客 {data.totals.visitors}</div>
        </div>
      </div>

      <div className="card p-4 sm:p-5" data-analytics-users>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-[17px] font-bold text-ink">登录用户活跃度</h3>
          <span className="text-[11.5px] text-muted">
            近 {days} 天活跃 {data.range.activeUsers} 人 · 活跃天数 = 区间内有访问记录的自然日数
          </span>
        </div>
        {data.users.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-muted">近 {days} 天暂无登录用户访问记录。用户登录后浏览站点页面即会自动统计。</p>
        ) : (
          <ul className="mt-3 divide-y divide-line/70">
            {data.users.map((u) => {
              const initial = (u.displayName || u.username || '?').slice(0, 1).toUpperCase();
              const ratio = Math.min(100, Math.round((u.activeDays / days) * 100));
              return (
                <li key={u.userId} data-analytics-user-row className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-[12.5px]">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[11.5px] font-bold text-primary-ink">{initial}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-ink">{u.displayName}</span>
                      <span className="truncate text-[11.5px] text-muted">@{u.username}</span>
                      {u.role === 'admin' && <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary">管理员</span>}
                      {u.isFounder && <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary">创始版</span>}
                      {!u.isFounder && u.tier === 'vip' && <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold">充值</span>}
                    </span>
                    <span className="mt-0.5 truncate font-mono text-[11px] text-muted" title={u.topPath || undefined}>
                      常访问 {u.topPath || '—'}
                    </span>
                  </span>
                  <span className="flex w-[132px] shrink-0 flex-col gap-1">
                    <span className="flex items-center justify-between text-[11.5px] text-muted tnum">
                      <span>活跃 {u.activeDays}/{days} 天</span>
                      <span>PV {u.views}</span>
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <span className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.max(4, ratio)}%` }} />
                    </span>
                  </span>
                  <span className="w-[88px] shrink-0 text-right text-[11.5px] text-muted tnum" title={`最近活跃 ${u.lastActiveAt} UTC`}>
                    {fmtTime(u.lastActiveAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-[17px] font-bold text-ink">每日访问趋势</h3>
          <span className="text-[11.5px] text-muted">柱高为 PV，悬停查看 UV</span>
        </div>
        {hasData ? (
          <div className="mt-4 flex h-40 items-end gap-1 overflow-x-auto pb-0.5">
            {data.daily.map((d) => {
              const h = Math.max(3, Math.round((d.views / maxViews) * 100));
              return (
                <div key={d.date} className="flex h-full min-w-[10px] flex-1 flex-col items-center justify-end gap-1" title={`${d.date} · PV ${d.views} · UV ${d.visitors}`}>
                  <span className="text-[10px] text-muted tnum">{d.views > 0 ? d.views : ''}</span>
                  <div
                    className={`w-full rounded-t ${d.views > 0 ? 'bg-primary/80' : 'bg-surface-3'}`}
                    style={{ height: `${h}%` }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-line px-4 py-8 text-center text-[12.5px] text-muted">
            还没有访问记录。部署新版本后，有人访问站点页面就会自动记录下来。
          </div>
        )}
        <div className="mt-1.5 flex justify-between text-[10.5px] text-muted">
          <span>{data.daily[0]?.date?.slice(5)}</span>
          <span>{data.daily[data.daily.length - 1]?.date?.slice(5)}</span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4 sm:p-5">
          <h3 className="font-display text-[17px] font-bold text-ink">热门页面</h3>
          {data.topPaths.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-muted">暂无数据</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.topPaths.map((p) => (
                <li key={p.path}>
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate font-mono text-ink" title={p.path}>
                      {p.path}
                    </span>
                    <span className="shrink-0 text-muted tnum">
                      PV {p.views} · UV {p.visitors}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(4, Math.round((p.views / maxPath) * 100))}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card p-4 sm:p-5">
          <h3 className="font-display text-[17px] font-bold text-ink">访问来源</h3>
          {data.referrers.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-muted">暂无数据</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.referrers.map((r) => (
                <li key={r.source}>
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate text-ink" title={r.source}>
                      {r.source}
                    </span>
                    <span className="shrink-0 text-muted tnum">{r.views} 次</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full bg-gold/70" style={{ width: `${Math.max(4, Math.round((r.views / maxRef) * 100))}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card p-4 sm:p-5">
        <h3 className="font-display text-[17px] font-bold text-ink">最近访问</h3>
        {data.recent.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-muted">暂无访问记录</p>
        ) : (
          <ul className="mt-3 divide-y divide-line/70">
            {data.recent.map((r, i) => (
              <li key={`${r.createdAt}-${r.path}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-[12.5px]">
                <span className="w-[88px] shrink-0 text-muted tnum">{fmtTime(r.createdAt)}</span>
                <span
                  data-recent-user
                  className={`inline-flex max-w-[132px] shrink-0 items-center gap-1 truncate rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    r.user ? 'bg-primary-soft text-primary' : 'bg-surface-3/70 text-muted'
                  }`}
                  title={r.user ? `@${r.user.username}` : undefined}
                >
                  {r.user ? r.user.displayName : '匿名访客'}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-ink" title={r.path}>
                  {r.path}
                </span>
                <span className="shrink-0 text-[11.5px] text-muted">{refHost(r.referrer)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
