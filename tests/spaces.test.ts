import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import { runMigrations } from '@/lib/server/migrations';
import { createCollection, ensureUploadCollection } from '@/lib/server/importer';
import { getSpaceBySlug, listCollections, listSpaces } from '@/lib/server/queries';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `bridge-deck-spaces-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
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

describe('spaces: 空间与牌集归属', () => {
  it('初始化自动内置三个公开空间：专业赛事空间、Oozora空间、合工之家空间', () => {
    const spaces = listSpaces();
    expect(spaces.map((s) => s.slug)).toEqual(['pro-events', 'oozora', 'hegong']);
    expect(spaces.map((s) => s.title)).toEqual(['专业赛事空间', 'Oozora空间', '合工之家空间']);
    expect(spaces.every((s) => s.isPublic)).toBe(true);
    expect(getSpaceBySlug('oozora')?.title).toBe('Oozora空间');
    expect(getSpaceBySlug('hegong')?.subtitle).toBe('合肥工人文化宫桥牌活动');
    expect(getSpaceBySlug('hegong')?.description).toContain('合肥工人文化宫');
    expect(getSpaceBySlug('nope')).toBeNull();
  });

  it('新建牌集自动归属：默认/牌友上传归 Oozora空间，赛事归专业赛事空间，也可显式指定', () => {
    const uploadsId = ensureUploadCollection();
    const pro = getSpaceBySlug('pro-events')!;
    const oozora = getSpaceBySlug('oozora')!;
    const hegong = getSpaceBySlug('hegong')!;

    createCollection({ title: 'USBC 测试', slug: 'usbc-test', kind: 'event', isPublic: true });
    createCollection({ title: '合工练习', slug: 'hg-practice', kind: 'event', isPublic: true, spaceId: hegong.id });

    const all = listCollections({ includePrivate: true });
    expect(all.find((c) => c.id === uploadsId)?.spaceSlug).toBe('oozora');
    expect(all.find((c) => c.slug === 'usbc-test')?.spaceId).toBe(pro.id);
    expect(all.find((c) => c.slug === 'hg-practice')?.spaceId).toBe(hegong.id);
    expect(listCollections({ spaceId: hegong.id }).map((c) => c.slug)).toEqual(['hg-practice']);
    expect(listCollections({ spaceId: oozora.id }).map((c) => c.slug)).toEqual(['uploads']);
  });

  it('旧库（仅应用 v0 初始表结构）升级时自动补齐内置空间与牌集归属', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hayato-v0-schema-'));
    try {
      fs.copyFileSync(path.join(process.cwd(), 'db', 'migrations', 'v0_01_schema.sql'), path.join(tmpDir, 'v0_01_schema.sql'));
      const raw = new DatabaseSync(dbFile);
      raw.exec('PRAGMA foreign_keys = ON;');
      runMigrations(raw, tmpDir);
      // 模拟升级前的旧牌集：没有空间归属
      raw.exec(`INSERT INTO collections (slug, title, kind, category, is_public) VALUES
        ('jingkai-old','经开旧牌局','event','线下牌局',1),
        ('uploads-old','牌友旧上传','set','个人牌集',1),
        ('legacy-event','旧赛事','event','经典赛事',1)`);
      raw.close();
      resetDbCache();
      const fresh = getDb(); // 应用剩余迁移：v0_02 补空间/归属，v1_01 用户体系
      const rows = fresh.prepare('SELECT c.slug, s.slug AS space FROM collections c LEFT JOIN spaces s ON s.id = c.space_id ORDER BY c.slug').all() as { slug: string; space: string | null }[];
      const map = Object.fromEntries(rows.map((r) => [r.slug, r.space]));
      expect(map['jingkai-old']).toBe('hegong');
      expect(map['uploads-old']).toBe('oozora');
      expect(map['legacy-event']).toBe('pro-events');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('listSpaces 只统计公开牌集/牌局；公开空间列表可过滤私密', () => {
    const pro = getSpaceBySlug('pro-events')!;
    createCollection({ title: '公开赛事', slug: 'pub', isPublic: true, spaceId: pro.id });
    createCollection({ title: '私密赛事', slug: 'priv', isPublic: false, spaceId: pro.id });
    const space = getSpaceBySlug('pro-events')!;
    expect(space.collectionCount).toBe(1);
    expect(listSpaces({ includePrivate: true }).length).toBeGreaterThanOrEqual(3);
  });
});
