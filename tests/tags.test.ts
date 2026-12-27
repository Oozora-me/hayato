import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import {
  createTag,
  deleteTag,
  getBoardTags,
  listAdminTags,
  listTags,
  setBoardTags,
  updateTag,
} from '@/lib/server/tags';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-tags-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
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

function seedBoard(): number {
  const db = getDb();
  const col = db
    .prepare("INSERT INTO collections (space_id, slug, title, kind, category, is_public) VALUES ((SELECT id FROM spaces WHERE slug='hegong'), 'tag-test', '标签测试', 'event', '经典赛事', 1)")
    .run();
  const collectionId = Number(col.lastInsertRowid);
  const board = db.prepare('INSERT INTO boards (collection_id, board_no, pbn) VALUES (?, 1, ?)').run(collectionId, '');
  return Number(board.lastInsertRowid);
}

describe('tags: 牌例标签', () => {
  it('初始化 6 个默认标签，按 sort_order 排序', () => {
    const tags = listTags();
    expect(tags.map((t) => t.slug)).toEqual([
      'nt-continuation',
      'single-suit-bidding',
      'multi-suit-bidding',
      'declarer-play',
      'opening-lead',
      'defense',
    ]);
    expect(tags.every((t) => t.name && t.category)).toBe(true);
  });

  it('保存与覆盖手动标签，并保留其他来源的标签', () => {
    const boardId = seedBoard();
    const first = setBoardTags(boardId, ['nt-continuation', 'declarer-play'], null, 'manual');
    expect(first.map((t) => t.slug)).toEqual(['nt-continuation', 'declarer-play']);

    // 模拟未来的 AI 自动标签
    setBoardTags(boardId, ['defense'], null, 'auto');
    expect(getBoardTags(boardId).map((t) => t.slug)).toEqual(['nt-continuation', 'declarer-play', 'defense']);

    // 覆盖手动标签时，自动标签仍保留
    const next = setBoardTags(boardId, ['opening-lead'], 1, 'manual');
    expect(next.map((t) => t.slug)).toEqual(['opening-lead', 'defense']);

    // 清空手动标签，自动标签仍保留
    const cleared = setBoardTags(boardId, [], 1, 'manual');
    expect(cleared.map((t) => t.slug)).toEqual(['defense']);
  });

  it('拒绝不存在的标签', () => {
    const boardId = seedBoard();
    expect(() => setBoardTags(boardId, ['not-a-tag'], 1)).toThrow(/不存在的标签/);
  });

  it('后台新增、修改、排序与删除标签', () => {
    const created = createTag({ slug: 'stayman', name: 'Stayman 问叫', category: '约定叫', description: '1NT 开叫后的 2♣ 问高花', sortOrder: 5 });
    expect(created).toMatchObject({ slug: 'stayman', name: 'Stayman 问叫', category: '约定叫', sortOrder: 5, usageCount: 0 });
    // 排序后排在第一位
    expect(listTags()[0].slug).toBe('stayman');
    expect(listAdminTags().find((t) => t.id === created.id)?.usageCount).toBe(0);

    const updated = updateTag(created.id, { name: 'Stayman', category: '叫牌', sortOrder: 70 });
    expect(updated).toMatchObject({ name: 'Stayman', category: '叫牌', description: '1NT 开叫后的 2♣ 问高花', sortOrder: 70 });
    expect(listTags().at(-1)?.slug).toBe('stayman');

    deleteTag(created.id);
    expect(listTags().some((t) => t.slug === 'stayman')).toBe(false);
  });

  it('后台标签参数校验：非法标识、重复标识、空名称', () => {
    expect(() => createTag({ slug: 'Bad Slug', name: '坏标识' })).toThrow(/标签标识/);
    expect(() => createTag({ slug: 'nt-continuation', name: '重复' })).toThrow(/已存在/);
    expect(() => createTag({ slug: 'empty-name', name: '  ' })).toThrow(/名称不能为空/);
    expect(() => updateTag(9999, { name: '不存在' })).toThrow(/标签不存在/);
  });

  it('已被牌局使用的标签拒绝删除，并返回使用次数', () => {
    const boardId = seedBoard();
    setBoardTags(boardId, ['nt-continuation'], 1, 'manual');
    const row = listAdminTags().find((t) => t.slug === 'nt-continuation');
    expect(row?.usageCount).toBe(1);
    expect(() => deleteTag(row!.id)).toThrow(/已被 1 副牌使用/);

    // 取消牌局标签后可删除
    setBoardTags(boardId, [], 1, 'manual');
    deleteTag(row!.id);
    expect(listTags().some((t) => t.slug === 'nt-continuation')).toBe(false);
  });
});
