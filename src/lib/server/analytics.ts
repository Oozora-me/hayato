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

export function recordPageView(input: { path: string; referrer?: string; visitor: string }): void {
  const referrer = (input.referrer ?? '').trim().slice(0, 500);
  getDb()
    .prepare('INSERT INTO page_views (path, referrer, visitor, created_at) VALUES (?, ?, ?, datetime(\'now\'))')
    .run(normalizePath(input.path), referrer, input.visitor);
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

export interface AnalyticsReport {
  days: number;
  generatedAt: string;
  totals: { views: number; visitors: number };
  today: { views: number; visitors: number };
  range: { views: number; visitors: number };
  daily: AnalyticsDailyPoint[];
  topPaths: { path: string; views: number; visitors: number }[];
  referrers: { source: string; views: number }[];
  recent: { path: string; referrer: string; createdAt: string }[];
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

export function getAnalyticsReport(daysInput = 7): AnalyticsReport {
  const days = Math.min(90, Math.max(1, Math.floor(daysInput) || 7));
  const db = getDb();
  const today = shanghaiDay(0);
  const cutoff = shanghaiDay(days - 1);

  const totalsRow = db.prepare('SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views').get() as { views: number; visitors: number };
  const todayRow = db
    .prepare("SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views WHERE date(created_at, '+8 hours') = ?")
    .get(today) as { views: number; visitors: number };
  const rangeRow = db
    .prepare("SELECT COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM page_views WHERE date(created_at, '+8 hours') >= ?")
    .get(cutoff) as { views: number; visitors: number };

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

  const recentRows = db
    .prepare('SELECT path, referrer, created_at FROM page_views ORDER BY id DESC LIMIT 30')
    .all() as unknown as { path: string; referrer: string; created_at: string }[];

  return {
    days,
    generatedAt: new Date().toISOString(),
    totals: { views: Number(totalsRow.views ?? 0), visitors: Number(totalsRow.visitors ?? 0) },
    today: { views: Number(todayRow.views ?? 0), visitors: Number(todayRow.visitors ?? 0) },
    range: { views: Number(rangeRow.views ?? 0), visitors: Number(rangeRow.visitors ?? 0) },
    daily,
    topPaths: topPaths.map((r) => ({ path: r.path, views: Number(r.views ?? 0), visitors: Number(r.visitors ?? 0) })),
    referrers,
    recent: recentRows.map((r) => ({ path: r.path, referrer: r.referrer || '', createdAt: r.created_at })),
  };
}
