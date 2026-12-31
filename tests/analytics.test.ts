import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import { getAnalyticsReport, normalizePath, recordPageView, visitorHash } from '@/lib/server/analytics';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

function insertUser(username: string, displayName: string, role = 'user'): number {
  const db = getDb();
  const res = db
    .prepare("INSERT INTO users (username, display_name, password_hash, role, status) VALUES (?, ?, 'x', ?, 'active')")
    .run(username, displayName, role);
  return Number(res.lastInsertRowid);
}

function insertView(pathName: string, createdAt: string, userId: number | null, visitor = 'v1'): void {
  getDb()
    .prepare("INSERT INTO page_views (path, referrer, visitor, user_id, created_at) VALUES (?, '', ?, ?, ?)")
    .run(pathName, visitor, userId, createdAt);
}

function shanghaiDay(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(Date.now() - offsetDays * 86_400_000),
  );
}

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-analytics-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbFile}${suffix}`, { force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('analytics: 访问统计与登录用户活跃度', () => {
  it('normalizePath 去掉查询串并限制长度', () => {
    expect(normalizePath('/boards/1?x=1#top')).toBe('/boards/1');
    expect(normalizePath('relative/path')).toBe('/');
    expect(normalizePath('')).toBe('/');
    expect(visitorHash('1.2.3.4', 'UA')).toHaveLength(16);
  });

  it('recordPageView 写入登录用户 user_id，匿名访问为 NULL', () => {
    const adminId = insertUser('alice', '爱丽丝');
    recordPageView({ path: '/spaces?tab=1', referrer: 'https://example.com/a', visitor: 'aaa', userId: adminId });
    recordPageView({ path: '/events', referrer: '', visitor: 'bbb' });
    recordPageView({ path: '/tags', visitor: 'ccc', userId: 999999 as number });
    const rows = getDb().prepare('SELECT path, referrer, user_id FROM page_views ORDER BY id ASC').all() as unknown as {
      path: string;
      referrer: string;
      user_id: number | null;
    }[];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.path).toBe('/spaces');
    expect(Number(rows[0]?.user_id)).toBe(adminId);
    expect(rows[1]?.user_id).toBeNull();
    expect(rows[2]?.user_id).toBeNull(); // 用户不存在时退化为匿名，不触发外键错误
  });

  it('统计报告包含登录用户活跃度：浏览数、活跃天数、最近活跃与常访问页面', () => {
    const alice = insertUser('alice', '爱丽丝');
    const bob = insertUser('bob', '鲍勃', 'admin');
    // created_at 存 UTC；上海中午 12:00 = UTC 04:00，确保 date(created_at, '+8 hours') 落在预期自然日
    const noon = (offsetDays: number) => `${shanghaiDay(offsetDays)} 04:00:00`;
    insertView('/spaces', noon(0), alice);
    insertView('/spaces', noon(0), alice);
    insertView('/events', noon(0), alice);
    insertView('/boards/1', noon(1), alice);
    insertView('/tags', noon(0), bob);
    insertView('/tags', noon(0), bob);
    insertView('/', noon(0), null);

    const report = getAnalyticsReport(7);
    expect(report.range.views).toBe(7);
    expect(report.range.loggedInViews).toBe(6);
    expect(report.range.activeUsers).toBe(2);
    expect(report.today.loggedInViews).toBe(5);
    expect(report.today.activeUsers).toBe(2);
    expect(report.users).toHaveLength(2);

    expect(report.users.map((u) => u.userId)).toEqual([alice, bob]);
    const aliceRow = report.users[0]!;
    expect(aliceRow.displayName).toBe('爱丽丝');
    expect(aliceRow.username).toBe('alice');
    expect(aliceRow.role).toBe('user');
    expect(aliceRow.views).toBe(4);
    expect(aliceRow.topPath).toBe('/spaces');
    expect(aliceRow.activeDays).toBe(2);
    expect(aliceRow.lastActiveAt).toBe(noon(0));

    const bobRow = report.users.find((u) => u.userId === bob)!;
    expect(bobRow.role).toBe('admin');
    expect(bobRow.views).toBe(2);
    expect(bobRow.topPath).toBe('/tags');

    expect(report.recent).toHaveLength(7);
    expect(report.recent[0]?.user).toBeNull();
    expect(report.recent[1]?.user).toMatchObject({ id: bob, username: 'bob', displayName: '鲍勃', role: 'admin' });
    expect(report.recent[report.recent.length - 1]?.user).toMatchObject({ id: alice, displayName: '爱丽丝' });
  });

  it('时间区间外的访问不计入区间活跃度，历史匿名记录仍计入总览', () => {
    const alice = insertUser('alice', '爱丽丝');
    insertView('/spaces', '2020-01-01 01:00:00', alice);
    insertView('/', '2020-01-01 02:00:00', null, 'legacy');
    const report = getAnalyticsReport(7);
    expect(report.totals.views).toBe(2);
    expect(report.range.views).toBe(0);
    expect(report.range.activeUsers).toBe(0);
    expect(report.users).toHaveLength(0);
    expect(report.recent).toHaveLength(2);
    expect(report.recent[0]?.user).toBeNull();
    expect(report.recent[1]?.user?.id).toBe(alice);
  });
});
