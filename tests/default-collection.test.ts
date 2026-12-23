import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import {
  DEFAULT_COLLECTION_SLUG,
  DEFAULT_COLLECTION_TITLE,
  createCollection,
  ensureDefaultCollection,
} from '@/lib/server/importer';
import { listCollections } from '@/lib/server/queries';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(
    os.tmpdir(),
    `bridge-deck-default-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`,
  );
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

describe('default collection: 默认牌集初始化', () => {
  it('空库首次调用创建一个私密的「默认牌集」，排在最前', () => {
    const id = ensureDefaultCollection();
    const row = getDb().prepare('SELECT * FROM collections WHERE id = ?').get(id) as Record<string, unknown>;
    expect(row.title).toBe(DEFAULT_COLLECTION_TITLE);
    expect(row.slug).toBe(DEFAULT_COLLECTION_SLUG);
    expect(row.kind).toBe('set');
    expect(row.category).toBe('个人牌集');
    expect(Number(row.is_public)).toBe(0);
    expect(Number(row.sort_order)).toBe(0);
  });

  it('多次调用幂等，不会重复创建', () => {
    const first = ensureDefaultCollection();
    const second = ensureDefaultCollection();
    expect(second).toBe(first);
    const count = getDb().prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number };
    expect(Number(count.n)).toBe(1);
  });

  it('已有其它公开牌集时仍补建默认牌集，且不出现在公开列表里', () => {
    createCollection({ title: '2026 USBC 公开组', slug: 'usbc-open', isPublic: true, sortOrder: 10 });
    const id = ensureDefaultCollection();
    const all = listCollections({ includePrivate: true });
    expect(all[0]?.slug).toBe(DEFAULT_COLLECTION_SLUG);
    expect(all[0]?.id).toBe(id);
    const publicList = listCollections();
    expect(publicList.map((c) => c.slug)).not.toContain(DEFAULT_COLLECTION_SLUG);
    expect(publicList.map((c) => c.slug)).toContain('usbc-open');
  });

  it('默认牌集改名（slug 不变）时复用同一个；slug 改成正式赛事后会再补建默认牌集', () => {
    const id = ensureDefaultCollection();
    getDb().prepare('UPDATE collections SET title = ? WHERE id = ?').run('周六俱乐部牌局', id);
    expect(ensureDefaultCollection()).toBe(id);
    const one = getDb().prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number };
    expect(Number(one.n)).toBe(1);

    getDb().prepare('UPDATE collections SET slug = ? WHERE id = ?').run('saturday-club', id);
    const fresh = ensureDefaultCollection();
    expect(fresh).not.toBe(id);
    const two = getDb().prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number };
    expect(Number(two.n)).toBe(2);
  });
});
