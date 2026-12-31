import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import {
  createTag,
  deleteTag,
  getBoardTags,
  getBoardTagsMap,
  listAdminTags,
  listTags,
  setBoardTags,
  updateTag,
} from '@/lib/server/tags';
import { ADMIN_VIEWER } from '@/lib/server/access';
import { adminListBoards } from '@/lib/server/queries';
import { searchBoardsByTags } from '@/lib/server/tag-search';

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
  it('初始化 7 个默认标签（含练习场），按 sort_order 排序', () => {
    const tags = listTags();
    expect(tags.map((t) => t.slug)).toEqual([
      'nt-continuation',
      'single-suit-bidding',
      'multi-suit-bidding',
      'declarer-play',
      'opening-lead',
      'defense',
      'practice',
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

    const updated = updateTag(created.id, { name: 'Stayman', category: '叫牌', sortOrder: 110 });
    expect(updated).toMatchObject({ name: 'Stayman', category: '叫牌', description: '1NT 开叫后的 2♣ 问高花', sortOrder: 110 });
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

  it('按标签检索牌例：AND 语义、可见范围、使用次数与后台筛选', () => {
    const db = getDb();
    const colId = Number(
      db
        .prepare(
          "INSERT INTO collections (space_id, slug, title, kind, category, is_public) VALUES ((SELECT id FROM spaces WHERE slug='hegong'), 'tag-search', '标签检索', 'event', '经典赛事', 1)",
        )
        .run().lastInsertRowid,
    );
    const privateColId = Number(
      db
        .prepare(
          "INSERT INTO collections (space_id, slug, title, kind, category, is_public) VALUES ((SELECT id FROM spaces WHERE slug='hegong'), 'tag-search-private', '私密检索', 'event', '经典赛事', 0)",
        )
        .run().lastInsertRowid,
    );
    const b1 = Number(db.prepare('INSERT INTO boards (collection_id, board_no, pbn) VALUES (?, 1, ?)').run(colId, '').lastInsertRowid);
    const b2 = Number(db.prepare('INSERT INTO boards (collection_id, board_no, pbn) VALUES (?, 2, ?)').run(colId, '').lastInsertRowid);
    const b3 = Number(db.prepare('INSERT INTO boards (collection_id, board_no, pbn) VALUES (?, 1, ?)').run(privateColId, '').lastInsertRowid);
    setBoardTags(b1, ['nt-continuation', 'declarer-play']);
    setBoardTags(b2, ['nt-continuation']);
    setBoardTags(b3, ['defense']);

    // 匿名只能看到公开牌集里的已打标牌局；私密牌集的牌局与标签计数均不可见
    const all = searchBoardsByTags({ viewer: null });
    expect(all.taggedTotal).toBe(2);
    expect(all.total).toBe(2);
    expect(all.tags.find((t) => t.slug === 'nt-continuation')?.visibleBoardCount).toBe(2);
    expect(all.tags.find((t) => t.slug === 'declarer-play')?.visibleBoardCount).toBe(1);
    expect(all.tags.find((t) => t.slug === 'defense')?.visibleBoardCount).toBe(0);
    expect(all.boards.map((x) => x.board.id).sort()).toEqual([b1, b2].sort());
    expect(all.boards[0]?.collectionTitle).toBe('标签检索');
    expect(all.boards[0]?.tags.map((t) => t.slug)).toEqual(['nt-continuation', 'declarer-play']);

    // 单个标签
    const nt = searchBoardsByTags({ tagSlugs: ['nt-continuation'], viewer: null });
    expect(nt.selected).toEqual(['nt-continuation']);
    expect(nt.total).toBe(2);

    // 多个标签为 AND（同时包含）
    const both = searchBoardsByTags({ tagSlugs: ['nt-continuation', 'declarer-play'], viewer: null });
    expect(both.selected).toEqual(['nt-continuation', 'declarer-play']);
    expect(both.total).toBe(1);
    expect(both.boards.map((x) => x.board.id)).toEqual([b1]);

    // 不存在的标签被忽略（回退为全部已打标牌局）
    const unknown = searchBoardsByTags({ tagSlugs: ['not-exist'], viewer: null });
    expect(unknown.selected).toEqual([]);
    expect(unknown.total).toBe(2);

    // 管理员可见私密牌集
    const admin = searchBoardsByTags({ viewer: ADMIN_VIEWER });
    expect(admin.taggedTotal).toBe(3);
    expect(admin.tags.find((t) => t.slug === 'defense')?.visibleBoardCount).toBe(1);

    // 后台牌局检索按标签筛选
    expect(adminListBoards({ tagSlug: 'declarer-play' }).rows.map((r) => r.id)).toEqual([b1]);
    expect(adminListBoards({ tagSlug: 'defense' }).total).toBe(1);
    expect(adminListBoards({ tagSlug: 'nt-continuation' }).total).toBe(2);

    // 批量读取标签
    const map = getBoardTagsMap([b1, b2, b3]);
    expect(map.get(b1)?.map((t) => t.slug)).toEqual(['nt-continuation', 'declarer-play']);
    expect(map.get(b2)?.map((t) => t.slug)).toEqual(['nt-continuation']);
    expect(map.get(b3)?.map((t) => t.slug)).toEqual(['defense']);
  });
});
