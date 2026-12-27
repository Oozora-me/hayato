import { getDb } from './db';
import {
  ADMIN_VIEWER,
  canViewCollection,
  canViewSpace,
  memberSpaceIds,
  normalizeViewer,
  type Viewer,
} from './access';
import {
  mapBoardRecord,
  mapBoardSummary,
  type BoardGroup,
  type BoardRecord,
  type BoardSummary,
  type RawBoardRow,
} from './boards';
import { getBoardTagsMap } from './tags';

export interface CollectionSummary {
  id: number;
  /** 所属空间（后续账号/权限体系可按空间授权） */
  spaceId: number | null;
  spaceTitle: string;
  spaceSlug: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  kind: string;
  category: string;
  location: string;
  startDate: string;
  endDate: string;
  sourceUrl: string;
  accent: string;
  isPublic: boolean;
  /** 所属空间是否公开 */
  spacePublic: boolean;
  /** 是否允许从本地牌库上传牌局到此牌集 */
  allowUpload: boolean;
  /** 个人牌集：归属用户 id（普通牌集为 null） */
  ownerUserId: number | null;
  isPersonal: boolean;
  ownerName: string;
  sortOrder: number;
  createdAt: string;
  boardCount: number;
  roundCount: number;
  stageCount: number;
}

export interface SpaceSummary {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  isPublic: boolean;
  allowRegister: boolean;
  allowMemberUpload: boolean;
  sortOrder: number;
  collectionCount: number;
  boardCount: number;
}

export interface RoundSummary {
  id: number;
  stageId: number;
  collectionId: number;
  title: string;
  subtitle: string;
  sortOrder: number;
  sourceFile: string;
  boardCount: number;
}

export interface StageSummary {
  id: number;
  collectionId: number;
  title: string;
  description: string;
  sortOrder: number;
  rounds: RoundSummary[];
}

export interface CollectionDetail extends CollectionSummary {
  stages: StageSummary[];
}

export interface RoundDetail {
  round: RoundSummary;
  stageTitle: string;
  collection: CollectionSummary;
  boards: BoardSummary[];
  groups: BoardGroup[];
}

export interface BoardPageData {
  board: BoardRecord;
  round: RoundSummary | null;
  stageTitle: string;
  collection: CollectionSummary;
  groups: BoardGroup[];
  groupIndex: number;
  variantIndex: number;
  /** 当前导航范围所在的牌桌号（空字符串表示未标注牌桌） */
  tableNo: string;
  /** 同一轮次中出现过的牌桌号（用于切换牌桌） */
  tableOptions: string[];
}

interface RawCollectionRow {
  id: number;
  space_id: number | null;
  space_title?: string | null;
  space_slug?: string | null;
  space_is_public?: number | null;
  owner_user_id?: number | null;
  is_personal?: number | null;
  owner_name?: string | null;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  kind: string;
  category: string;
  location: string;
  start_date: string;
  end_date: string;
  source_url: string;
  accent: string;
  is_public: number;
  allow_upload?: number;
  sort_order: number;
  created_at: string;
  board_count?: number;
  round_count?: number;
  stage_count?: number;
}

const COLLECTION_SELECT = `
SELECT c.*,
  (SELECT title FROM spaces s WHERE s.id = c.space_id) AS space_title,
  (SELECT slug FROM spaces s WHERE s.id = c.space_id) AS space_slug,
  (SELECT is_public FROM spaces s WHERE s.id = c.space_id) AS space_is_public,
  (SELECT display_name FROM users u WHERE u.id = c.owner_user_id) AS owner_name,
  (SELECT COUNT(*) FROM boards b WHERE b.collection_id = c.id) AS board_count,
  (SELECT COUNT(*) FROM rounds r WHERE r.collection_id = c.id) AS round_count,
  (SELECT COUNT(*) FROM stages s WHERE s.collection_id = c.id) AS stage_count
FROM collections c
`;

function mapCollection(row: RawCollectionRow): CollectionSummary {
  return {
    id: row.id,
    spaceId: row.space_id === null || row.space_id === undefined ? null : Number(row.space_id),
    spaceTitle: row.space_title ?? '',
    spaceSlug: row.space_slug ?? '',
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? '',
    description: row.description ?? '',
    kind: row.kind ?? 'event',
    category: row.category ?? '',
    location: row.location ?? '',
    startDate: row.start_date ?? '',
    endDate: row.end_date ?? '',
    sourceUrl: row.source_url ?? '',
    accent: row.accent ?? 'emerald',
    isPublic: Boolean(row.is_public),
    spacePublic: row.space_is_public === null || row.space_is_public === undefined ? true : Boolean(row.space_is_public),
    allowUpload: Boolean(row.allow_upload),
    ownerUserId: row.owner_user_id === null || row.owner_user_id === undefined ? null : Number(row.owner_user_id),
    isPersonal: Boolean(row.is_personal),
    ownerName: row.owner_name ?? '',
    sortOrder: row.sort_order ?? 0,
    createdAt: row.created_at,
    boardCount: Number(row.board_count ?? 0),
    roundCount: Number(row.round_count ?? 0),
    stageCount: Number(row.stage_count ?? 0),
  };
}

export function listCollections(options?: {
  includePrivate?: boolean;
  spaceId?: number | null;
  viewer?: Viewer | null;
}): CollectionSummary[] {
  const clauses: string[] = [];
  const params: number[] = [];
  if (options?.spaceId !== undefined && options.spaceId !== null) {
    clauses.push('c.space_id = ?');
    params.push(options.spaceId);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = getDb()
    .prepare(`${COLLECTION_SELECT} ${where} ORDER BY c.sort_order ASC, c.id ASC`)
    .all(...params) as unknown as RawCollectionRow[];
  const list = rows.map(mapCollection);
  if (options?.includePrivate || options?.viewer?.isAdmin) return list;
  const viewer = normalizeViewer(options?.viewer);
  return list.filter((c) => canViewCollection(c, viewer));
}

interface RawSpaceRow {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  is_public: number;
  allow_register?: number;
  allow_member_upload?: number;
  sort_order: number;
  collection_count?: number;
  board_count?: number;
}

function mapSpace(row: RawSpaceRow): SpaceSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? '',
    description: row.description ?? '',
    isPublic: Boolean(row.is_public),
    allowRegister: Boolean(row.allow_register),
    allowMemberUpload: row.allow_member_upload === undefined ? true : Boolean(row.allow_member_upload),
    sortOrder: row.sort_order ?? 0,
    collectionCount: Number(row.collection_count ?? 0),
    boardCount: Number(row.board_count ?? 0),
  };
}

const SPACE_SELECT = `
SELECT s.*,
  (SELECT COUNT(*) FROM collections c WHERE c.space_id = s.id AND c.is_public = 1) AS collection_count,
  (SELECT COUNT(*) FROM boards b JOIN collections c ON c.id = b.collection_id WHERE c.space_id = s.id AND c.is_public = 1) AS board_count
FROM spaces s
`;

export function listSpaces(options?: { includePrivate?: boolean; viewer?: Viewer | null }): SpaceSummary[] {
  const rows = getDb()
    .prepare(`${SPACE_SELECT} ORDER BY s.sort_order ASC, s.id ASC`)
    .all() as unknown as RawSpaceRow[];
  const spaces = rows.map(mapSpace);
  if (options?.includePrivate || options?.viewer?.isAdmin) return spaces;
  const viewer = normalizeViewer(options?.viewer);
  const memberIds = memberSpaceIds(viewer.userId);
  return spaces.filter((s) => canViewSpace(s, viewer) || (viewer.userId !== null && memberIds.has(s.id)));
}

export function getSpaceBySlug(slug: string): SpaceSummary | null {
  const row = getDb()
    .prepare(`${SPACE_SELECT} WHERE s.slug = ?`)
    .get(slug) as RawSpaceRow | undefined;
  return row ? mapSpace(row) : null;
}

export interface UploadTarget {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  isPersonal: boolean;
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  /** 是否为当前用户的主空间（管理员可上传目标恒为 false） */
  isPrimarySpace: boolean;
}

/** 空间允许上传时，可被站点管理员上传的公开牌集（非个人牌集；后台可为任意牌集开启 allow_upload），按空间顺序排列 */
export function listUploadableCollections(): UploadTarget[] {
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.slug, c.title, c.subtitle, c.space_id,
              s.slug AS space_slug, s.title AS space_title
       FROM collections c JOIN spaces s ON s.id = c.space_id
       WHERE c.allow_upload = 1 AND c.is_public = 1 AND c.is_personal = 0 AND s.allow_member_upload = 1
       ORDER BY s.sort_order ASC, s.id ASC, c.sort_order ASC, c.id ASC`,
    )
    .all() as unknown as {
    id: number;
    slug: string;
    title: string;
    subtitle: string;
    space_id: number;
    space_slug: string;
    space_title: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    subtitle: r.subtitle ?? '',
    isPersonal: false,
    spaceId: Number(r.space_id),
    spaceSlug: r.space_slug ?? '',
    spaceTitle: r.space_title ?? '',
    isPrimarySpace: false,
  }));
}

/**
 * 按当前登录身份列出可上传目标：
 * - 管理员：空间允许上传时公开且开启 `allow_upload` 的非个人牌集 + 自己在允许上传空间的个人牌集；
 * - 空间 owner/editor：空间允许上传时公开且开启 `allow_upload` 的非个人牌集（同时需有编辑权限）+ 自己在允许上传空间的个人牌集；
 * - 普通用户：自己在允许上传空间的个人牌集。
 * 空间级 `allow_member_upload=1` 是所有上传的总开关；非个人牌集还必须同时满足 `is_public=1` 且 `allow_upload=1`。
 * 排序：当前用户的主空间在最前，其次按空间顺序；同空间内个人牌集优先，再按牌集顺序。
 */
type UploadTargetRow = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  is_personal: number;
  space_id: number;
  space_slug: string;
  space_title: string;
  space_is_primary: number;
};

function mapUploadTargetRows(rows: UploadTargetRow[]): UploadTarget[] {
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    subtitle: r.subtitle ?? '',
    isPersonal: Boolean(r.is_personal),
    spaceId: Number(r.space_id),
    spaceSlug: r.space_slug ?? '',
    spaceTitle: r.space_title ?? '',
    isPrimarySpace: Boolean(r.space_is_primary),
  }));
}

export function listUploadTargetsForViewer(viewer?: Viewer | null): UploadTarget[] {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) {
    // 管理员账号：公开且开启上传的非个人牌集 + 自己的个人牌集
    const rows = getDb()
      .prepare(
        `SELECT c.id, c.slug, c.title, c.subtitle, c.is_personal,
                s.id AS space_id, s.slug AS space_slug, s.title AS space_title,
                COALESCE(m.is_primary, 0) AS space_is_primary
         FROM collections c
         JOIN spaces s ON s.id = c.space_id
         LEFT JOIN space_members m ON m.space_id = c.space_id AND m.user_id = ?
         WHERE (
           (c.is_personal = 1 AND c.owner_user_id = ? AND s.allow_member_upload = 1)
           OR
           (c.is_personal = 0 AND c.is_public = 1 AND c.allow_upload = 1 AND s.allow_member_upload = 1)
         )
         ORDER BY COALESCE(m.is_primary, 0) DESC, s.sort_order ASC, s.id ASC, c.is_personal DESC, c.sort_order ASC, c.id ASC`,
      )
      .all(v.userId, v.userId) as unknown as UploadTargetRow[];
    return mapUploadTargetRows(rows);
  }
  if (v.userId === null) return [];
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.slug, c.title, c.subtitle, c.is_personal,
              s.id AS space_id, s.slug AS space_slug, s.title AS space_title,
              m.is_primary AS space_is_primary
       FROM collections c
       JOIN spaces s ON s.id = c.space_id
       JOIN space_members m ON m.space_id = c.space_id AND m.user_id = ?
       WHERE (
         (c.is_personal = 1 AND c.owner_user_id = ? AND s.allow_member_upload = 1)
         OR
         (c.is_personal = 0 AND c.allow_upload = 1 AND c.is_public = 1 AND s.allow_member_upload = 1 AND m.role IN ('owner', 'editor'))
       )
       ORDER BY m.is_primary DESC, s.sort_order ASC, s.id ASC, c.is_personal DESC, c.sort_order ASC, c.id ASC`,
    )
    .all(v.userId, v.userId) as unknown as UploadTargetRow[];
  return mapUploadTargetRows(rows);
}

/** 注册页可选主空间（开放注册且公开的空间） */
export function listRegisterableSpaces(): { id: number; slug: string; title: string; subtitle: string }[] {
  const rows = getDb()
    .prepare('SELECT id, slug, title, subtitle FROM spaces WHERE allow_register = 1 ORDER BY sort_order ASC, id ASC')
    .all() as unknown as { id: number; slug: string; title: string; subtitle: string }[];
  return rows.map((r) => ({ id: Number(r.id), slug: String(r.slug), title: String(r.title), subtitle: String(r.subtitle ?? '') }));
}

/** 某用户的个人牌集列表（「我的」页面使用） */
export function listPersonalCollectionsForUser(userId: number): CollectionSummary[] {
  const rows = getDb()
    .prepare(`${COLLECTION_SELECT} WHERE c.is_personal = 1 AND c.owner_user_id = ? ORDER BY c.id ASC`)
    .all(userId) as unknown as RawCollectionRow[];
  return rows.map(mapCollection);
}

function getCollectionRow(slugOrId: string | number): RawCollectionRow | undefined {
  const db = getDb();
  if (typeof slugOrId === 'number') {
    return db.prepare(`${COLLECTION_SELECT} WHERE c.id = ?`).get(slugOrId) as unknown as RawCollectionRow | undefined;
  }
  return db.prepare(`${COLLECTION_SELECT} WHERE c.slug = ?`).get(slugOrId) as unknown as RawCollectionRow | undefined;
}

export function getCollectionBySlug(slug: string): CollectionSummary | null {
  const row = getCollectionRow(slug);
  return row ? mapCollection(row) : null;
}

export function getCollectionById(id: number): CollectionSummary | null {
  const row = getCollectionRow(id);
  return row ? mapCollection(row) : null;
}

export function getCollectionDetail(
  slugOrId: string | number,
  options?: { includePrivate?: boolean; viewer?: Viewer | null },
): CollectionDetail | null {
  const row = getCollectionRow(slugOrId);
  if (!row) return null;
  const collection = mapCollection(row);
  if (options?.viewer && !options.includePrivate && !canViewCollection(collection, options.viewer)) return null;
  const db = getDb();

  const stageRows = db
    .prepare('SELECT id, collection_id, title, description, sort_order FROM stages WHERE collection_id = ? ORDER BY sort_order ASC, id ASC')
    .all(collection.id) as unknown as { id: number; collection_id: number; title: string; description: string; sort_order: number }[];

  const roundRows = db
    .prepare(`
      SELECT r.id, r.stage_id, r.collection_id, r.title, r.subtitle, r.sort_order, r.source_file,
        (SELECT COUNT(*) FROM boards b WHERE b.round_id = r.id) AS board_count
      FROM rounds r WHERE r.collection_id = ? ORDER BY r.sort_order ASC, r.id ASC
    `)
    .all(collection.id) as unknown as {
      id: number; stage_id: number; collection_id: number; title: string; subtitle: string; sort_order: number; source_file: string; board_count: number;
    }[];

  const roundsByStage = new Map<number, RoundSummary[]>();
  for (const r of roundRows) {
    const list = roundsByStage.get(r.stage_id) ?? [];
    list.push({
      id: r.id,
      stageId: r.stage_id,
      collectionId: r.collection_id,
      title: r.title,
      subtitle: r.subtitle ?? '',
      sortOrder: r.sort_order,
      sourceFile: r.source_file ?? '',
      boardCount: Number(r.board_count ?? 0),
    });
    roundsByStage.set(r.stage_id, list);
  }

  const stages: StageSummary[] = stageRows.map((s) => ({
    id: s.id,
    collectionId: s.collection_id,
    title: s.title,
    description: s.description ?? '',
    sortOrder: s.sort_order,
    rounds: roundsByStage.get(s.id) ?? [],
  }));

  return { ...collection, stages };
}

const SUMMARY_COLS = 'b.id, b.collection_id, b.round_id, b.board_no, b.room, b.table_no, b.contract, b.declarer, b.result, b.ns_score, b.scoring, b.dealer, b.vulnerable, b.ns_names, b.ew_names, b.has_play';

function roomOrder(room: string): number {
  const r = room.trim().toLowerCase();
  if (r === 'open') return 0;
  if (r === 'closed') return 1;
  return 2;
}

/** 把同一轮次的多条记录按牌号分组（开室/闭室两个版本归为一副牌） */
export function groupBoards(boards: BoardSummary[]): BoardGroup[] {
  const map = new Map<string, BoardSummary[]>();
  for (const b of boards) {
    const key = b.boardNo > 0 ? `n:${b.boardNo}` : `id:${b.id}`;
    const list = map.get(key) ?? [];
    list.push(b);
    map.set(key, list);
  }
  const groups: BoardGroup[] = [];
  for (const variants of map.values()) {
    variants.sort((a, b) => roomOrder(a.room) - roomOrder(b.room) || a.id - b.id);
    const first = variants[0]!;
    groups.push({ boardNo: first.boardNo, variants });
  }
  groups.sort((a, b) => {
    if (a.boardNo === 0 && b.boardNo !== 0) return 1;
    if (b.boardNo === 0 && a.boardNo !== 0) return -1;
    return a.boardNo - b.boardNo || (a.variants[0]?.id ?? 0) - (b.variants[0]?.id ?? 0);
  });
  return groups;
}

export function getRoundDetail(roundId: number, options?: { includePrivate?: boolean; viewer?: Viewer | null }): RoundDetail | null {
  const db = getDb();
  const roundRow = db.prepare('SELECT id, stage_id, collection_id, title, subtitle, sort_order, source_file FROM rounds WHERE id = ?').get(roundId) as
    | { id: number; stage_id: number; collection_id: number; title: string; subtitle: string; sort_order: number; source_file: string }
    | undefined;
  if (!roundRow) return null;
  const collection = getCollectionById(roundRow.collection_id);
  if (!collection) return null;
  const viewer = options?.includePrivate ? ADMIN_VIEWER : normalizeViewer(options?.viewer);
  if (!canViewCollection(collection, viewer)) return null;

  const boardRows = db
    .prepare(`SELECT ${SUMMARY_COLS} FROM boards b WHERE b.round_id = ? ORDER BY b.board_no ASC, b.id ASC`)
    .all(roundId) as unknown as RawBoardRow[];
  const boards = boardRows.map(mapBoardSummary);
  const tagsByBoard = getBoardTagsMap(boards.map((b) => b.id));
  for (const board of boards) board.boardTags = tagsByBoard.get(board.id) ?? [];

  const stageRow = db.prepare('SELECT title FROM stages WHERE id = ?').get(roundRow.stage_id) as { title: string } | undefined;

  return {
    round: {
      id: roundRow.id,
      stageId: roundRow.stage_id,
      collectionId: roundRow.collection_id,
      title: roundRow.title,
      subtitle: roundRow.subtitle ?? '',
      sortOrder: roundRow.sort_order,
      sourceFile: roundRow.source_file ?? '',
      boardCount: boards.length,
    },
    stageTitle: stageRow?.title ?? '',
    collection,
    boards,
    groups: groupBoards(boards),
  };
}

export function naturalTableCompare(a: string, b: string): number {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b, 'zh-CN', { numeric: true });
}

/** 同一轮次里按「牌号 + 牌桌」定位牌局（用于牌桌切换） */
export function findBoardIdInTable(roundId: number, boardNo: number, tableNo: string): number | null {
  const row = getDb()
    .prepare('SELECT id FROM boards WHERE round_id = ? AND board_no = ? AND table_no = ? ORDER BY id ASC LIMIT 1')
    .get(roundId, boardNo, tableNo) as { id: number } | undefined;
  return row?.id ?? null;
}

export function getBoardPageData(
  boardId: number,
  options?: { includePrivate?: boolean; table?: string; viewer?: Viewer | null },
): BoardPageData | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId) as unknown as RawBoardRow | undefined;
  if (!row) return null;
  const collection = getCollectionById(row.collection_id);
  if (!collection) return null;
  const viewer = options?.includePrivate ? ADMIN_VIEWER : normalizeViewer(options?.viewer);
  if (!canViewCollection(collection, viewer)) return null;

  const board = mapBoardRecord(row);
  let round: RoundSummary | null = null;
  let stageTitle = '';
  let groups: BoardGroup[] = [];
  let groupIndex = 0;
  let variantIndex = 0;
  let tableOptions: string[] = [];
  // 导航范围固定为当前牌局所在的牌桌（query 中的 table 参数仅用于回链展示，不改变同一副牌的归属）
  const tableNo = row.table_no ?? '';

  if (row.round_id !== null) {
    const detail = getRoundDetail(row.round_id, { includePrivate: true });
    if (detail) {
      round = detail.round;
      stageTitle = detail.stageTitle;
      tableOptions = [...new Set(detail.boards.map((b) => b.tableNo))].sort(naturalTableCompare);
      // 导航范围限定在同一牌桌内：每副牌默认只有开室/闭室两个版本
      const tableBoards = detail.boards.filter((b) => b.tableNo === tableNo);
      const scoped = tableBoards.length > 0 ? tableBoards : detail.boards.filter((b) => b.id === boardId);
      groups = groupBoards(scoped);
      groupIndex = groups.findIndex((g) => g.variants.some((v) => v.id === boardId));
      if (groupIndex < 0) groupIndex = 0;
      variantIndex = Math.max(0, groups[groupIndex]?.variants.findIndex((v) => v.id === boardId) ?? 0);
    }
  }
  if (groups.length === 0) {
    groups = [{ boardNo: board.boardNo, variants: [board] }];
    groupIndex = 0;
    variantIndex = 0;
  }

  return { board, round, stageTitle, collection, groups, groupIndex, variantIndex, tableNo, tableOptions };
}

/** 批量读取若干牌局的 PBN 文本（供牌局工作台在导航变体中展示） */
export function getBoardPbnMap(ids: number[]): Map<number, string> {
  const map = new Map<number, string>();
  const unique = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))];
  if (unique.length === 0) return map;
  const placeholders = unique.map(() => '?').join(',');
  const rows = getDb()
    .prepare(`SELECT id, pbn FROM boards WHERE id IN (${placeholders})`)
    .all(...unique) as unknown as { id: number; pbn: string }[];
  for (const row of rows) map.set(row.id, row.pbn);
  return map;
}

/** 某轮次某张牌桌的全部牌局（含 PBN 文本，供批量双明手使用） */
export function getTableBoardRecords(roundId: number, tableNo: string): BoardRecord[] {
  const rows = getDb()
    .prepare('SELECT * FROM boards WHERE round_id = ? AND table_no = ? ORDER BY board_no ASC, id ASC')
    .all(roundId, tableNo) as unknown as RawBoardRow[];
  return rows.map(mapBoardRecord);
}

/** 后台：牌局检索（分页） */
export function adminListBoards(options: {
  collectionId?: number;
  roundId?: number;
  query?: string;
  tagSlug?: string;
  limit?: number;
  offset?: number;
}): { rows: BoardSummary[]; total: number } {
  const db = getDb();
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (options.collectionId) {
    conditions.push('b.collection_id = ?');
    params.push(options.collectionId);
  }
  if (options.roundId) {
    conditions.push('b.round_id = ?');
    params.push(options.roundId);
  }
  if (options.query?.trim()) {
    const q = `%${options.query.trim()}%`;
    conditions.push('(b.contract LIKE ? OR b.ns_names LIKE ? OR b.ew_names LIKE ? OR CAST(b.board_no AS TEXT) LIKE ?)');
    params.push(q, q, q, q);
  }
  if (options.tagSlug?.trim()) {
    conditions.push(
      'EXISTS (SELECT 1 FROM board_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.board_id = b.id AND t.slug = ?)',
    );
    params.push(options.tagSlug.trim().toLowerCase());
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = db.prepare(`SELECT COUNT(*) AS n FROM boards b ${where}`).get(...params) as { n: number };
  const limit = Math.min(200, Math.max(1, options.limit ?? 50));
  const offset = Math.max(0, options.offset ?? 0);
  const rows = db
    .prepare(`SELECT ${SUMMARY_COLS} FROM boards b ${where} ORDER BY b.round_id IS NULL, b.round_id, b.board_no, b.id LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as unknown as RawBoardRow[];
  return { rows: rows.map(mapBoardSummary), total: Number(totalRow.n ?? 0) };
}

/** 全站统计（首页展示用） */
export function getSiteStats(): { collections: number; rounds: number; boards: number; plays: number; players: number } {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM collections WHERE is_public = 1) AS collections,
      (SELECT COUNT(*) FROM rounds r JOIN collections c ON c.id = r.collection_id WHERE c.is_public = 1) AS rounds,
      (SELECT COUNT(*) FROM boards b JOIN collections c ON c.id = b.collection_id WHERE c.is_public = 1) AS boards,
      (SELECT COUNT(*) FROM boards b JOIN collections c ON c.id = b.collection_id WHERE c.is_public = 1 AND b.has_play = 1) AS plays,
      (SELECT COUNT(DISTINCT name) FROM (
          SELECT ns_names AS name FROM boards WHERE ns_names <> ''
          UNION ALL SELECT ew_names FROM boards WHERE ew_names <> ''
      )) AS players
  `).get() as { collections: number; rounds: number; boards: number; plays: number; players: number };
  return {
    collections: Number(row.collections ?? 0),
    rounds: Number(row.rounds ?? 0),
    boards: Number(row.boards ?? 0),
    plays: Number(row.plays ?? 0),
    players: Number(row.players ?? 0),
  };
}
