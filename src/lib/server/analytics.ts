import { createHash } from 'node:crypto';
import { getDb } from './db';

/** 每日轮换的访客指纹：IP + UA + 当天日期哈希，不保存原始 IP/UA */
export function visitorHash(ip: string, userAgent: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return createHash('sha256').update(`${day}|${ip}|${userAgent}`).digest('hex').slice(0, 16);
}

export function normalizePath(input: string): string {
  const raw = (input || '/').split(/[?#]/)[0]?.trim() ?? '/';
  if (!raw.startsWith('/')) return '/';
  return raw.slice(0, 300) || '/';
}

export function recordPageView(input: { path: string; referrer?: string; visitor: string; userId?: number | null }): void {
  const referrer = (input.referrer ?? '').trim().slice(0, 500);
  const userId = Number.isInteger(input.userId) && Number(input.userId) > 0 ? Number(input.userId) : null;
  getDb()
    .prepare(
      "INSERT INTO page_views (path, referrer, visitor, user_id, created_at) VALUES (?, ?, ?, (SELECT id FROM users WHERE id = ?), datetime('now'))",
    )
    .run(normalizePath(input.path), referrer, input.visitor, userId);
}

const SHANGHAI_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });

function shanghaiDay(offsetDays = 0): string {
  return SHANGHAI_DATE.format(new Date(Date.now() - offsetDays * 86_400_000));
}

export interface AnalyticsDailyPoint {
  date: string;
  views: number;
  visitors: number;
}

export interface AnalyticsRecentView {
  path: string;
  referrer: string;
  createdAt: string;
  /** 登录用户信息；匿名访客为 null */
  user: { id: number; username: string; displayName: string; role: 'admin' | 'user' } | null;
}

export interface AnalyticsUserActivity {
  userId: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  tier: 'normal' | 'vip';
  isFounder: boolean;
  /** 区间内页面浏览量 */
  views: number;
  /** 区间内活跃天数（按上海时区自然日去重） */
  activeDays: number;
  /** 区间内最近一次访问时间（UTC） */
  lastActiveAt: string;
  /** 区间内浏览最多的页面 */
  topPath: string;
}

export interface AnalyticsReport {
  days: number;
  generatedAt: string;
  totals: { views: number; visitors: number };
  today: { views: number; visitors: number; loggedInViews: number; activeUsers: number };
  range: { views: number; visitors: number; loggedInViews: number; activeUsers: number };
  daily: AnalyticsDailyPoint[];
  topPaths: { path: string; views: number; visitors: number }[];
  referrers: { source: string; views: number }[];
  /** 区间内活跃的登录用户（按浏览量倒序） */
  users: AnalyticsUserActivity[];
  recent: AnalyticsRecentView[];
}

function referrerHost(referrer: string): string {
  if (!referrer) return '直接访问';
  try {
    const url = new URL(referrer);
    if (url.host === 'hayato.oozora.top' || url.host.startsWith('localhost') || url.host.startsWith('127.0.0.1')) return '站内跳转';
    return url.host;
  } catch {
    return referrer.slice(0, 60);
  }
}

function num(value: unknown): number {
  return Number(value ?? 0) || 0;
}

export function getAnalyticsReport(daysInput = 7): AnalyticsReport {
  const days = Math.min(90, Math.max(1, Math.floor(daysInput) || 7));
  const db = getDb();
  const today = shanghaiDay(0);
  const cutoff = shanghaiDay(days - 1);

  const totalsRow = db.prepare('SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views').get() as { views: number; visitors: number };
  const periodSql = `SELECT COUNT(*) AS views,
      COUNT(DISTINCT visitor) AS visitors,
      COALESCE(SUM(CASE WHEN user_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS logged_in_views,
      COUNT(DISTINCT CASE WHEN user_id IS NOT NULL THEN user_id END) AS active_users
    FROM page_views WHERE date(created_at, '+8 hours')`;
  const todayRow = db.prepare(`${periodSql} = ?`).get(today) as {
    views: number;
    visitors: number;
    logged_in_views: number;
    active_users: number;
  };
  const rangeRow = db.prepare(`${periodSql} >= ?`).get(cutoff) as {
    views: number;
    visitors: number;
    logged_in_views: number;
    active_users: number;
  };

  const dailyRows = db
    .prepare(
      "SELECT date(created_at, '+8 hours') AS day, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views WHERE date(created_at, '+8 hours') >= ? GROUP BY day ORDER BY day ASC",
    )
    .all(cutoff) as unknown as { day: string; views: number; visitors: number }[];
  const dailyMap = new Map(dailyRows.map((r) => [r.day, r]));
  const daily: AnalyticsDailyPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const date = shanghaiDay(i);
    const row = dailyMap.get(date);
    daily.push({ date, views: Number(row?.views ?? 0), visitors: Number(row?.visitors ?? 0) });
  }

  const topPaths = db
    .prepare(
      "SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views WHERE date(created_at, '+8 hours') >= ? GROUP BY path ORDER BY views DESC LIMIT 20",
    )
    .all(cutoff) as unknown as { path: string; views: number; visitors: number }[];

  const referrerRows = db
    .prepare(
      "SELECT referrer, COUNT(*) AS views FROM page_views WHERE date(created_at, '+8 hours') >= ? GROUP BY referrer ORDER BY views DESC LIMIT 60",
    )
    .all(cutoff) as unknown as { referrer: string; views: number }[];
  const refMap = new Map<string, number>();
  for (const row of referrerRows) {
    const source = referrerHost(row.referrer ?? '');
    refMap.set(source, (refMap.get(source) ?? 0) + Number(row.views ?? 0));
  }
  const referrers = [...refMap.entries()]
    .map(([source, views]) => ({ source, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 10);

  const userRows = db
    .prepare(
      `SELECT u.id AS user_id, u.username, u.display_name, u.role, u.tier, u.is_founder,
              COUNT(*) AS views,
              COUNT(DISTINCT date(pv.created_at, '+8 hours')) AS active_days,
              MAX(pv.created_at) AS last_active_at,
              (SELECT p2.path FROM page_views p2
                WHERE p2.user_id = pv.user_id AND date(p2.created_at, '+8 hours') >= ?
                GROUP BY p2.path ORDER BY COUNT(*) DESC, MAX(p2.created_at) DESC LIMIT 1) AS top_path
       FROM page_views pv JOIN users u ON u.id = pv.user_id
       WHERE pv.user_id IS NOT NULL AND date(pv.created_at, '+8 hours') >= ?
       GROUP BY u.id
       ORDER BY views DESC, last_active_at DESC
       LIMIT 50`,
    )
    .all(cutoff, cutoff) as unknown as {
    user_id: number;
    username: string;
    display_name: string;
    role: string;
    tier: string | null;
    is_founder: number | null;
    views: number;
    active_days: number;
    last_active_at: string;
    top_path: string | null;
  }[];
  const users: AnalyticsUserActivity[] = userRows.map((row) => ({
    userId: Number(row.user_id),
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role === 'admin' ? 'admin' : 'user',
    tier: row.tier === 'vip' ? 'vip' : 'normal',
    isFounder: Boolean(row.is_founder),
    views: num(row.views),
    activeDays: num(row.active_days),
    lastActiveAt: row.last_active_at,
    topPath: row.top_path ?? '',
  }));

  const recentRows = db
    .prepare(
      `SELECT pv.path, pv.referrer, pv.created_at, u.id AS user_id, u.username, u.display_name, u.role
       FROM page_views pv LEFT JOIN users u ON u.id = pv.user_id
       ORDER BY pv.id DESC LIMIT 30`,
    )
    .all() as unknown as {
    path: string;
    referrer: string;
    created_at: string;
    user_id: number | null;
    username: string | null;
    display_name: string | null;
    role: string | null;
  }[];

  return {
    days,
    generatedAt: new Date().toISOString(),
    totals: { views: Number(totalsRow.views ?? 0), visitors: Number(totalsRow.visitors ?? 0) },
    today: {
      views: num(todayRow.views),
      visitors: num(todayRow.visitors),
      loggedInViews: num(todayRow.logged_in_views),
      activeUsers: num(todayRow.active_users),
    },
    range: {
      views: num(rangeRow.views),
      visitors: num(rangeRow.visitors),
      loggedInViews: num(rangeRow.logged_in_views),
      activeUsers: num(rangeRow.active_users),
    },
    daily,
    topPaths: topPaths.map((r) => ({ path: r.path, views: Number(r.views ?? 0), visitors: Number(r.visitors ?? 0) })),
    referrers,
    users,
    recent: recentRows.map((r) => ({
      path: r.path,
      referrer: r.referrer || '',
      createdAt: r.created_at,
      user:
        r.user_id !== null
          ? {
              id: Number(r.user_id),
              username: r.username || '',
              displayName: r.display_name || r.username || '',
              role: r.role === 'admin' ? 'admin' : 'user',
            }
          : null,
    })),
  };
}
