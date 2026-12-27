import { getDb, nowIso, withTransaction } from './db';

export interface TagRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  sortOrder: number;
}

interface RawTagRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  sort_order: number;
}

function mapTag(row: RawTagRow): TagRow {
  return {
    id: Number(row.id),
    slug: row.slug,
    name: row.name,
    category: row.category || '通用',
    description: row.description ?? '',
    sortOrder: Number(row.sort_order ?? 0),
  };
}

/** 全部可选标签（按 sort_order 排序） */
export function listTags(): TagRow[] {
  const rows = getDb()
    .prepare('SELECT id, slug, name, category, description, sort_order FROM tags ORDER BY sort_order ASC, id ASC')
    .all() as unknown as RawTagRow[];
  return rows.map(mapTag);
}

/** 某副牌已打的标签（含手动与后续 AI 自动标签） */
export function getBoardTags(boardId: number): TagRow[] {
  const rows = getDb()
    .prepare(
      `SELECT t.id, t.slug, t.name, t.category, t.description, t.sort_order
       FROM board_tags bt JOIN tags t ON t.id = bt.tag_id
       WHERE bt.board_id = ?
       ORDER BY t.sort_order ASC, t.id ASC`,
    )
    .all(boardId) as unknown as RawTagRow[];
  return rows.map(mapTag);
}

/** 批量读取多副牌的标签（供牌局列表/检索展示，避免 N+1 查询） */
export function getBoardTagsMap(boardIds: number[]): Map<number, TagRow[]> {
  const map = new Map<number, TagRow[]>();
  const unique = [...new Set(boardIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (unique.length === 0) return map;
  const placeholders = unique.map(() => '?').join(',');
  const rows = getDb()
    .prepare(
      `SELECT bt.board_id, t.id, t.slug, t.name, t.category, t.description, t.sort_order
       FROM board_tags bt JOIN tags t ON t.id = bt.tag_id
       WHERE bt.board_id IN (${placeholders})
       ORDER BY t.sort_order ASC, t.id ASC`,
    )
    .all(...unique) as unknown as (RawTagRow & { board_id: number })[];
  for (const row of rows) {
    const boardId = Number(row.board_id);
    const list = map.get(boardId) ?? [];
    list.push(mapTag(row));
    map.set(boardId, list);
  }
  return map;
}

/**
 * 覆盖写入某副牌的手动标签（保留其他来源如未来 AI 自动标签）。
 * @param source 标签来源，手动打标为 'manual'
 */
export function setBoardTags(boardId: number, slugs: string[], createdBy: number | null = null, source = 'manual'): TagRow[] {
  const unique = [...new Set(slugs.map((s) => String(s ?? '').trim()).filter(Boolean))];
  const tags = listTags();
  const bySlug = new Map(tags.map((t) => [t.slug, t]));
  const unknown = unique.filter((s) => !bySlug.has(s));
  if (unknown.length > 0) throw new Error(`包含不存在的标签：${unknown.join('、')}`);

  withTransaction((tx) => {
    tx.prepare('DELETE FROM board_tags WHERE board_id = ? AND source = ?').run(boardId, source);
    const insert = tx.prepare(
      `INSERT INTO board_tags (board_id, tag_id, source, created_by, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(board_id, tag_id) DO UPDATE SET source = excluded.source, created_by = excluded.created_by`,
    );
    const now = nowIso();
    for (const slug of unique) {
      insert.run(boardId, bySlug.get(slug)!.id, source, createdBy, now);
    }
  });
  return getBoardTags(boardId);
}

/* ------------------------------- 后台维护 ------------------------------- */

export interface AdminTagRow extends TagRow {
  /** 已被多少副牌使用（含手动与未来自动标签） */
  usageCount: number;
}

interface RawAdminTagRow extends RawTagRow {
  usage_count: number;
}

function mapAdminTag(row: RawAdminTagRow): AdminTagRow {
  return { ...mapTag(row), usageCount: Number(row.usage_count ?? 0) };
}

/** 后台视角：全部标签 + 使用次数（按 sort_order 排序） */
export function listAdminTags(): AdminTagRow[] {
  const rows = getDb()
    .prepare(
      `SELECT t.id, t.slug, t.name, t.category, t.description, t.sort_order,
              (SELECT COUNT(*) FROM board_tags bt WHERE bt.tag_id = t.id) AS usage_count
       FROM tags t
       ORDER BY t.sort_order ASC, t.id ASC`,
    )
    .all() as unknown as RawAdminTagRow[];
  return rows.map(mapAdminTag);
}

function getAdminTag(id: number): AdminTagRow {
  const row = getDb()
    .prepare(
      `SELECT t.id, t.slug, t.name, t.category, t.description, t.sort_order,
              (SELECT COUNT(*) FROM board_tags bt WHERE bt.tag_id = t.id) AS usage_count
       FROM tags t WHERE t.id = ?`,
    )
    .get(id) as unknown as RawAdminTagRow | undefined;
  if (!row) throw new Error('标签不存在');
  return mapAdminTag(row);
}

function normalizeSlug(raw: unknown): string {
  const slug = String(raw ?? '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(slug)) {
    throw new Error('标签标识只能包含小写字母、数字与连字符，需以字母或数字开头，且不超过 48 个字符');
  }
  return slug;
}

function normalizeTagName(raw: unknown): string {
  const name = String(raw ?? '').trim();
  if (!name) throw new Error('标签名称不能为空');
  if (name.length > 24) throw new Error('标签名称不能超过 24 个字符');
  return name;
}

function normalizeCategory(raw: unknown): string {
  const category = String(raw ?? '').trim() || '通用';
  if (category.length > 20) throw new Error('标签分类不能超过 20 个字符');
  return category;
}

function normalizeDescription(raw: unknown): string {
  const description = String(raw ?? '').trim();
  if (description.length > 120) throw new Error('标签说明不能超过 120 个字符');
  return description;
}

function normalizeSortOrder(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.min(9999, Math.max(0, Math.round(n)));
}

export interface TagInput {
  slug: string;
  name: string;
  category?: string;
  description?: string;
  sortOrder?: number;
}

export function createTag(input: TagInput): AdminTagRow {
  const slug = normalizeSlug(input.slug);
  const name = normalizeTagName(input.name);
  const category = normalizeCategory(input.category);
  const description = normalizeDescription(input.description);
  const sortOrder = normalizeSortOrder(input.sortOrder);
  const db = getDb();
  const exists = db.prepare('SELECT 1 AS x FROM tags WHERE slug = ?').get(slug);
  if (exists) throw new Error(`标签标识「${slug}」已存在`);
  const result = db
    .prepare('INSERT INTO tags (slug, name, category, description, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(slug, name, category, description, sortOrder);
  return getAdminTag(Number(result.lastInsertRowid));
}

export interface TagPatch {
  name?: string;
  category?: string;
  description?: string;
  sortOrder?: number;
}

/** 修改标签（slug 创建后不可变，避免影响本地牌库中按 slug 保存的标签） */
export function updateTag(id: number, patch: TagPatch): AdminTagRow {
  const current = getAdminTag(id);
  const name = patch.name === undefined ? current.name : normalizeTagName(patch.name);
  const category = patch.category === undefined ? current.category : normalizeCategory(patch.category);
  const description = patch.description === undefined ? current.description : normalizeDescription(patch.description);
  const sortOrder = patch.sortOrder === undefined ? current.sortOrder : normalizeSortOrder(patch.sortOrder);
  getDb()
    .prepare('UPDATE tags SET name = ?, category = ?, description = ?, sort_order = ? WHERE id = ?')
    .run(name, category, description, sortOrder, id);
  return getAdminTag(id);
}

/** 删除标签：已被牌局使用时拒绝，避免静默丢失已有标签数据 */
export function deleteTag(id: number): void {
  const tag = getAdminTag(id);
  if (tag.usageCount > 0) {
    throw new Error(`标签「${tag.name}」已被 ${tag.usageCount} 副牌使用，无法删除；可修改名称或先在前端取消相关牌局的标签`);
  }
  getDb().prepare('DELETE FROM tags WHERE id = ?').run(id);
}
