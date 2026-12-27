import { getDb } from './db';
import type { Viewer } from './access';
import { mapBoardSummary, type BoardSummary, type RawBoardRow } from './boards';
import { listCollections } from './queries';
import { getBoardTagsMap, listTags, type TagRow } from './tags';

export interface TagSearchTag extends TagRow {
  /** 当前访问者可见牌局中，带有该标签的牌局数 */
  visibleBoardCount: number;
}

export interface TagSearchBoardItem {
  board: BoardSummary;
  collectionId: number;
  collectionSlug: string;
  collectionTitle: string;
  roundId: number | null;
  roundTitle: string;
  tags: TagRow[];
}

export interface TagSearchResult {
  /** 全部标签（含当前访问者可见牌局中的使用次数） */
  tags: TagSearchTag[];
  /** 本次生效的筛选标签 slug（已过滤不存在的标签，按标签顺序） */
  selected: string[];
  /** 当前访问者可见、且带标签的牌局总数（无筛选时为全部已打标牌局） */
  taggedTotal: number;
  /** 命中筛选条件的牌局总数（可能大于 boards.length） */
  total: number;
  boards: TagSearchBoardItem[];
  limit: number;
}

const BOARD_COLS =
  'b.id, b.collection_id, b.round_id, b.board_no, b.room, b.table_no, b.contract, b.declarer, b.result, b.ns_score, b.scoring, b.dealer, b.vulnerable, b.ns_names, b.ew_names, b.has_play';

const DEFAULT_LIMIT = 120;
const MAX_LIMIT = 200;

/**
 * 按标签检索当前访问者可见的牌局。
 * - 可见范围复用 `listCollections({ viewer })`（公开牌集 / 本人个人牌集 / 管理员等）；
 * - 传入多个标签时要求牌局同时包含全部所选标签（AND）；
 * - 未选择标签时返回全部已打标的牌局；
 * - 只统计与返回当前访问者可见的牌局，避免泄露私密牌集信息。
 */
export function searchBoardsByTags(options: {
  tagSlugs?: string[];
  viewer?: Viewer | null;
  limit?: number;
}): TagSearchResult {
  const allTags = listTags();
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(options.limit ?? DEFAULT_LIMIT)));
  const visibleCollections = listCollections({ viewer: options.viewer ?? null });
  const collectionIds = visibleCollections.map((c) => c.id);

  if (collectionIds.length === 0) {
    return {
      tags: allTags.map((t) => ({ ...t, visibleBoardCount: 0 })),
      selected: [],
      taggedTotal: 0,
      total: 0,
      boards: [],
      limit,
    };
  }

  const db = getDb();
  const inCollections = collectionIds.map(() => '?').join(',');

  const countRows = db
    .prepare(
      `SELECT bt.tag_id, COUNT(DISTINCT bt.board_id) AS n
       FROM board_tags bt JOIN boards b ON b.id = bt.board_id
       WHERE b.collection_id IN (${inCollections})
       GROUP BY bt.tag_id`,
    )
    .all(...collectionIds) as unknown as { tag_id: number; n: number }[];
  const countByTagId = new Map(countRows.map((r) => [Number(r.tag_id), Number(r.n)]));
  const tags: TagSearchTag[] = allTags.map((t) => ({ ...t, visibleBoardCount: countByTagId.get(t.id) ?? 0 }));

  const wanted = new Set((options.tagSlugs ?? []).map((s) => String(s ?? '').trim().toLowerCase()).filter(Boolean));
  // 按标签自身顺序输出 selected，过滤不存在的 slug
  const selected = allTags.filter((t) => wanted.has(t.slug)).map((t) => t.slug);

  const taggedRow = db
    .prepare(
      `SELECT COUNT(DISTINCT bt.board_id) AS n
       FROM board_tags bt JOIN boards b ON b.id = bt.board_id
       WHERE b.collection_id IN (${inCollections})`,
    )
    .get(...collectionIds) as { n: number };
  const taggedTotal = Number(taggedRow?.n ?? 0);

  const conditions = [`b.collection_id IN (${inCollections})`];
  const params: (string | number)[] = [...collectionIds];
  if (selected.length > 0) {
    const slugMarks = selected.map(() => '?').join(',');
    conditions.push(
      `b.id IN (SELECT bt.board_id FROM board_tags bt JOIN tags t ON t.id = bt.tag_id
                WHERE t.slug IN (${slugMarks})
                GROUP BY bt.board_id HAVING COUNT(DISTINCT t.slug) = ?)`,
    );
    params.push(...selected, selected.length);
  } else {
    conditions.push('EXISTS (SELECT 1 FROM board_tags bt WHERE bt.board_id = b.id)');
  }
  const where = `WHERE ${conditions.join(' AND ')}`;

  const totalRow = db.prepare(`SELECT COUNT(*) AS n FROM boards b ${where}`).get(...params) as { n: number };
  const total = Number(totalRow?.n ?? 0);

  const rows = db
    .prepare(
      `SELECT ${BOARD_COLS}, c.slug AS collection_slug, c.title AS collection_title, r.title AS round_title
       FROM boards b
       JOIN collections c ON c.id = b.collection_id
       LEFT JOIN rounds r ON r.id = b.round_id
       ${where}
       ORDER BY c.sort_order ASC, c.id ASC, COALESCE(r.sort_order, 0) ASC, COALESCE(r.id, 0) ASC, b.board_no ASC, b.id ASC
       LIMIT ?`,
    )
    .all(...params, limit) as unknown as (RawBoardRow & {
    collection_slug: string;
    collection_title: string;
    round_title: string | null;
  })[];

  const tagsByBoard = getBoardTagsMap(rows.map((r) => r.id));
  const boards: TagSearchBoardItem[] = rows.map((row) => ({
    board: mapBoardSummary(row),
    collectionId: Number(row.collection_id),
    collectionSlug: row.collection_slug ?? '',
    collectionTitle: row.collection_title ?? '',
    roundId: row.round_id,
    roundTitle: row.round_title ?? '',
    tags: tagsByBoard.get(row.id) ?? [],
  }));

  return { tags, selected, taggedTotal, total, boards, limit };
}
