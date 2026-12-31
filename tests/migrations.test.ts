import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appliedMigrations, runMigrations } from '@/lib/server/migrations';
import { getDb, resetDbCache } from '@/lib/server/db';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;
const realMigrations = path.join(process.cwd(), 'db', 'migrations');

function cleanup(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${file}${suffix}`, { force: true });
    } catch {
      /* ignore */
    }
  }
}

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-mig-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  cleanup(dbFile);
});

describe('migrations: 版本化 SQL 迁移', () => {
  it('新库按顺序应用全部版本迁移并记录 schema_migrations', () => {
    const db = getDb();
    expect(appliedMigrations(db)).toEqual([
      'v0_01_schema',
      'v0_02_seed_spaces',
      'v1_01_users_permissions',
      'v1_02_default_space_permissions',
      'v1_03_v1_2_ai_tiers_tags_support',
      'v1_04_page_views_user',
      'v1_05_supporters_wording',
      'v2_01_practice',
    ]);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as unknown as { name: string }[]).map((r) => r.name);
    for (const t of [
      'spaces',
      'collections',
      'users',
      'sessions',
      'space_members',
      'schema_migrations',
      'supporters',
      'ai_usage',
      'tags',
      'board_tags',
      'bidding_systems',
      'bidding_system_versions',
      'practice_sessions',
    ]) {
      expect(tables).toContain(t);
    }
    const userCols = (db.prepare('PRAGMA table_info(users)').all() as unknown as { name: string }[]).map((c) => c.name);
    expect(userCols).toContain('tier');
    expect(userCols).toContain('is_founder');
    const pageViewCols = (db.prepare('PRAGMA table_info(page_views)').all() as unknown as { name: string }[]).map((c) => c.name);
    expect(pageViewCols).toContain('user_id');
    const tagSlugs = (db.prepare('SELECT slug FROM tags ORDER BY sort_order').all() as unknown as { slug: string }[]).map((r) => r.slug);
    expect(tagSlugs).toEqual([
      'nt-continuation',
      'single-suit-bidding',
      'multi-suit-bidding',
      'declarer-play',
      'opening-lead',
      'defense',
      'practice',
    ]);
    const supporters = db.prepare('SELECT display_name, avatar_url FROM supporters ORDER BY sort_order').all() as unknown as {
      display_name: string;
      avatar_url: string;
    }[];
    expect(supporters).toHaveLength(2);
    const badges = db.prepare('SELECT DISTINCT badge FROM supporters').all() as unknown as { badge: string }[];
    expect(badges.map((b) => b.badge)).toEqual(['打赏牌友']);
    expect(supporters[0]?.avatar_url).toBe('/supporters/support-1.jpg');
    const spaces = db
      .prepare('SELECT slug, is_public, allow_register, allow_member_upload FROM spaces ORDER BY sort_order')
      .all() as unknown as {
      slug: string;
      is_public: number;
      allow_register: number;
      allow_member_upload: number;
    }[];
    expect(spaces.map((s) => s.slug)).toEqual(['pro-events', 'oozora', 'hegong']);
    for (const space of spaces) {
      expect(space.is_public).toBe(1);
      const open = space.slug === 'hegong';
      expect(space.allow_register, `${space.slug}.allow_register`).toBe(open ? 1 : 0);
      expect(space.allow_member_upload, `${space.slug}.allow_member_upload`).toBe(open ? 1 : 0);
    }
  });

  it('已应用的迁移不会重复执行（后台修改的开关不会被后续启动覆盖）', () => {
    const db = getDb();
    db.prepare("UPDATE spaces SET allow_register = 0 WHERE slug = 'hegong'").run();
    resetDbCache();
    const again = getDb();
    const row = again.prepare("SELECT allow_register FROM spaces WHERE slug = 'hegong'").get() as { allow_register: number };
    expect(Number(row.allow_register)).toBe(0);
  });

  it('旧 v0 数据库升级到 v1：保留既有数据并补齐用户体系列/表', () => {
    // 只应用 v0 迁移模拟线上旧库
    const v0Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hayato-v0-'));
    try {
      for (const name of ['v0_01_schema.sql', 'v0_02_seed_spaces.sql']) {
        fs.copyFileSync(path.join(realMigrations, name), path.join(v0Dir, name));
      }
      const db = new DatabaseSync(dbFile);
      db.exec('PRAGMA foreign_keys = ON');
      runMigrations(db, v0Dir);
      db.prepare("INSERT INTO collections (space_id, slug, title, kind, category, is_public) VALUES ((SELECT id FROM spaces WHERE slug='hegong'), 'old-set', '旧牌集', 'event', '经典赛事', 1)").run();
      db.prepare("INSERT INTO page_views (path, referrer, visitor) VALUES ('/', '', 'old-visitor')").run();
      const before = (db.prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number }).n;
      const applied = runMigrations(db, realMigrations);
      expect(applied).toContain('v1_01_users_permissions');
      expect(applied).toContain('v1_02_default_space_permissions');
      expect(applied).toContain('v1_03_v1_2_ai_tiers_tags_support');
      expect(applied).toContain('v1_04_page_views_user');
      expect(applied).toContain('v1_05_supporters_wording');
      const upgraded = db
        .prepare("SELECT slug, is_public, allow_register, allow_member_upload FROM spaces WHERE slug IN ('pro-events', 'oozora', 'hegong')")
        .all() as unknown as { slug: string; is_public: number; allow_register: number; allow_member_upload: number }[];
      for (const space of upgraded) {
        expect(space.is_public).toBe(1);
        const open = space.slug === 'hegong';
        expect(space.allow_register).toBe(open ? 1 : 0);
        expect(space.allow_member_upload).toBe(open ? 1 : 0);
      }
      const after = (db.prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number }).n;
      expect(after).toBe(before);
      const row = db.prepare("SELECT owner_user_id, is_personal FROM collections WHERE slug = 'old-set'").get() as { owner_user_id: unknown; is_personal: number };
      expect(row.owner_user_id).toBeNull();
      expect(Number(row.is_personal)).toBe(0);
      const cols = (db.prepare('PRAGMA table_info(spaces)').all() as unknown as { name: string }[]).map((c) => c.name);
      expect(cols).toContain('allow_register');
      expect(cols).toContain('allow_member_upload');
      expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(0); // 管理员账号由应用启动时补建
      const oldPv = db.prepare("SELECT path, visitor, user_id FROM page_views WHERE visitor = 'old-visitor'").get() as { path: string; visitor: string; user_id: unknown };
      expect(oldPv.path).toBe('/');
      expect(oldPv.user_id).toBeNull();
      db.close();
    } finally {
      fs.rmSync(v0Dir, { recursive: true, force: true });
    }
  });
});
