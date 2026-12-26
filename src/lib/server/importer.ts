import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';
import { getTag } from '@/lib/core/board';
import type { Board } from '@/lib/core/types';
import { getDb, nowIso, setSetting, withTransaction } from './db';
import { extractBoardMeta } from './boards';

export interface NewCollectionInput {
  title: string;
  slug?: string;
  subtitle?: string;
  description?: string;
  kind?: string;
  category?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  sourceUrl?: string;
  accent?: string;
  isPublic?: boolean;
  /** 是否允许从本地牌库上传牌局到此牌集（默认不允许） */
  allowUpload?: boolean;
  /** 所属空间 id（不传时按内置空间自动归属：默认/牌友上传归 Oozora空间，其余归第一个空间） */
  spaceId?: number | null;
  /** 个人牌集归属用户 id（仅个人牌集使用） */
  ownerUserId?: number | null;
  /** 是否为用户个人牌集 */
  isPersonal?: boolean;
  sortOrder?: number;
}

export interface ImportedFile {
  name: string;
  content: string;
}

export interface ImportOptions {
  collectionId: number;
  /** 已有阶段 id；与 stageTitle 二选一 */
  stageId?: number | null;
  /** 追加到该阶段末尾；不存在则新建 */
  stageTitle?: string;
  /** 指定已有的轮次（所有文件合并进这一轮） */
  roundId?: number | null;
  /** 新建轮次的标题（仅单文件或合并导入时使用） */
  roundTitle?: string;
  /** 每个文件独立成为一轮（默认 true） */
  oneRoundPerFile?: boolean;
  files: ImportedFile[];
}

export interface ImportResult {
  collectionId: number;
  stageId: number;
  roundIds: number[];
  boardsInserted: number;
  filesProcessed: number;
  diagnostics: { file: string; level: string; message: string }[];
  errors: string[];
}

export function slugify(input: string): string {
  const base = input
    .trim()
    .toLowerCase()
    .replace(/['"’]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `set-${Date.now().toString(36)}`;
}

/** 保证 slug 唯一；若已被占用则追加 -2、-3… */
export function uniqueSlug(base: string, excludeId?: number): string {
  const db = getDb();
  let candidate = base;
  let n = 1;
  for (;;) {
    const row = db.prepare('SELECT id FROM collections WHERE slug = ?').get(candidate) as { id: number } | undefined;
    if (!row || (excludeId !== undefined && row.id === excludeId)) return candidate;
    n += 1;
    candidate = `${base}-${n}`;
  }
}

export function createCollection(input: NewCollectionInput, db: DatabaseSync = getDb()): number {
  const title = input.title.trim();
  if (!title) throw new Error('牌集标题不能为空');
  const baseSlug = slugify(input.slug?.trim() || title);
  // 唯一化（在同一 db 连接内查询）
  let slug = baseSlug;
  let n = 1;
  for (;;) {
    const exists = db.prepare('SELECT id FROM collections WHERE slug = ?').get(slug) as { id: number } | undefined;
    if (!exists) break;
    n += 1;
    slug = `${baseSlug}-${n}`;
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM collections').get() as { m: number };
  let spaceId: number | null = input.spaceId ?? null;
  if (spaceId !== null) {
    const ok = db.prepare('SELECT id FROM spaces WHERE id = ?').get(spaceId) as { id: number } | undefined;
    if (!ok) throw new Error('所属空间不存在');
  }
  if (spaceId === null) {
    const preferred = slug === 'default' || slug === 'uploads' ? 'oozora' : null;
    const row = preferred
      ? (db.prepare('SELECT id FROM spaces WHERE slug = ?').get(preferred) as { id: number } | undefined)
      : undefined;
    const fallback = row ?? (db.prepare('SELECT id FROM spaces ORDER BY sort_order ASC, id ASC LIMIT 1').get() as { id: number } | undefined);
    spaceId = fallback?.id ?? null;
  }
  const result = db
    .prepare(`
      INSERT INTO collections (space_id, owner_user_id, is_personal, slug, title, subtitle, description, kind, category, location, start_date, end_date, source_url, accent, is_public, allow_upload, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      spaceId,
      input.ownerUserId ?? null,
      input.isPersonal ? 1 : 0,
      slug,
      title,
      input.subtitle?.trim() ?? '',
      input.description?.trim() ?? '',
      input.kind?.trim() || 'event',
      input.category?.trim() ?? '',
      input.location?.trim() ?? '',
      input.startDate?.trim() ?? '',
      input.endDate?.trim() ?? '',
      input.sourceUrl?.trim() ?? '',
      input.accent?.trim() || 'emerald',
      input.isPublic === false ? 0 : 1,
      input.allowUpload ? 1 : 0,
      input.sortOrder ?? Number(maxOrder.m ?? 0) + 1,
      nowIso(),
      nowIso(),
    );
  return Number(result.lastInsertRowid);
}

export const DEFAULT_COLLECTION_SLUG = 'default';
export const DEFAULT_COLLECTION_TITLE = '默认牌集';

/**
 * 保证「默认牌集」存在（幂等）：
 * 初始化时自带一个私密的目标牌集，后台导入 PBN 无需每次先新建牌集；
 * 导入后可在「牌集管理」里改名或设为公开。
 */
export function ensureDefaultCollection(db: DatabaseSync = getDb()): number {
  const existing = db.prepare('SELECT id FROM collections WHERE slug = ?').get(DEFAULT_COLLECTION_SLUG) as { id: number } | undefined;
  if (existing) return existing.id;
  return createCollection(
    {
      title: DEFAULT_COLLECTION_TITLE,
      slug: DEFAULT_COLLECTION_SLUG,
      subtitle: '导入的个人牌局先放这里，可在「牌集管理」改名为正式赛事或设为公开',
      kind: 'set',
      category: '个人牌集',
      accent: 'emerald',
      isPublic: false,
      sortOrder: 0,
    },
    db,
  );
}

export const UPLOAD_COLLECTION_SLUG = 'uploads';
export const UPLOAD_COLLECTION_TITLE = '牌友上传';

/**
 * 保证「牌友上传」默认牌集存在（幂等）：
 * 只有开启了 allow_upload 的牌集才能接收本地牌库的云端上传；默认只自动创建这一个。
 */
export function ensureUploadCollection(db: DatabaseSync = getDb()): number {
  const existing = db.prepare('SELECT id FROM collections WHERE slug = ?').get(UPLOAD_COLLECTION_SLUG) as { id: number } | undefined;
  if (existing) return existing.id;
  const anyAllowed = db.prepare('SELECT id FROM collections WHERE allow_upload = 1 LIMIT 1').get() as { id: number } | undefined;
  if (anyAllowed) return anyAllowed.id;
  return createCollection(
    {
      title: UPLOAD_COLLECTION_TITLE,
      slug: UPLOAD_COLLECTION_SLUG,
      subtitle: '从本地牌库上传的牌局统一归档在这里',
      description:
        '牌友通过本地牌库上传的牌局会按上传时的牌集名称分轮次归档。管理员可在「管理后台 → 牌集管理」中为其他牌集开启或关闭上传权限。',
      kind: 'set',
      category: '个人牌集',
      accent: 'emerald',
      isPublic: true,
      allowUpload: true,
      sortOrder: 30,
    },
    db,
  );
}

export function updateCollection(id: number, patch: Partial<NewCollectionInput>): void {
  const db = getDb();
  const current = db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!current) throw new Error('牌集不存在');
  let slug = (patch.slug ?? String(current.slug ?? '')).trim() || String(current.slug);
  slug = uniqueSlug(slugify(slug), id);
  let nextSpaceId = current.space_id === null || current.space_id === undefined ? null : Number(current.space_id);
  if (patch.spaceId !== undefined) {
    if (patch.spaceId === null) {
      nextSpaceId = null;
    } else {
      const ok = db.prepare('SELECT id FROM spaces WHERE id = ?').get(patch.spaceId) as { id: number } | undefined;
      if (!ok) throw new Error('所属空间不存在');
      nextSpaceId = patch.spaceId;
    }
  }
  db.prepare(`
    UPDATE collections SET space_id = ?, slug = ?, title = ?, subtitle = ?, description = ?, kind = ?, category = ?, location = ?, start_date = ?, end_date = ?, source_url = ?, accent = ?, is_public = ?, allow_upload = ?, sort_order = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nextSpaceId,
    slug,
    (patch.title ?? String(current.title)).trim(),
    (patch.subtitle ?? String(current.subtitle ?? '')).trim(),
    (patch.description ?? String(current.description ?? '')).trim(),
    (patch.kind ?? String(current.kind ?? 'event')).trim() || 'event',
    (patch.category ?? String(current.category ?? '')).trim() || String(current.category ?? ''),
    (patch.location ?? String(current.location ?? '')).trim(),
    (patch.startDate ?? String(current.start_date ?? '')).trim(),
    (patch.endDate ?? String(current.end_date ?? '')).trim(),
    (patch.sourceUrl ?? String(current.source_url ?? '')).trim(),
    (patch.accent ?? String(current.accent ?? 'emerald')).trim() || 'emerald',
    patch.isPublic === undefined ? Number(current.is_public) : patch.isPublic ? 1 : 0,
    patch.allowUpload === undefined ? Number(current.allow_upload ?? 0) : patch.allowUpload ? 1 : 0,
    patch.sortOrder ?? Number(current.sort_order ?? 0),
    nowIso(),
    id,
  );
}

export function deleteCollection(id: number): void {
  getDb().prepare('DELETE FROM collections WHERE id = ?').run(id);
}

export function ensureStage(db: DatabaseSync, collectionId: number, title: string, description = ''): number {
  const trimmed = title.trim() || '牌局';
  const existing = db.prepare('SELECT id FROM stages WHERE collection_id = ? AND title = ?').get(collectionId, trimmed) as { id: number } | undefined;
  if (existing) return existing.id;
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM stages WHERE collection_id = ?').get(collectionId) as { m: number };
  const result = db
    .prepare('INSERT INTO stages (collection_id, title, description, sort_order) VALUES (?, ?, ?, ?)')
    .run(collectionId, trimmed, description, Number(maxOrder.m ?? 0) + 1);
  return Number(result.lastInsertRowid);
}

export function createRound(db: DatabaseSync, collectionId: number, stageId: number, title: string, subtitle: string, sourceFile: string): number {
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM rounds WHERE stage_id = ?')
    .get(stageId) as { m: number };
  const result = db
    .prepare('INSERT INTO rounds (stage_id, collection_id, title, subtitle, sort_order, source_file) VALUES (?, ?, ?, ?, ?, ?)')
    .run(stageId, collectionId, title.trim() || '未命名轮次', subtitle.trim(), Number(maxOrder.m ?? 0) + 1, sourceFile);
  return Number(result.lastInsertRowid);
}

const INSERT_BOARD_SQL = `
INSERT INTO boards (
  collection_id, round_id, board_no, room, table_no, contract, declarer, result, ns_score, scoring,
  dealer, vulnerable, ns_names, ew_names, has_play, pbn, tags_json, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

/** 把解析后的牌局批量写入数据库，返回写入条数 */
export function insertBoards(db: DatabaseSync, collectionId: number, roundId: number | null, boards: Board[]): number {
  const stmt = db.prepare(INSERT_BOARD_SQL);
  const now = nowIso();
  let count = 0;
  for (const board of boards) {
    const meta = extractBoardMeta(board);
    const pbn = serializeBoard(board);
    stmt.run(
      collectionId,
      roundId,
      meta.boardNo,
      meta.room,
      meta.tableNo,
      meta.contract,
      meta.declarer,
      meta.result,
      meta.nsScore,
      meta.scoring,
      meta.dealer,
      meta.vulnerable,
      meta.nsNames,
      meta.ewNames,
      meta.hasPlay,
      pbn,
      meta.tagsJson,
      now,
      now,
    );
    count += 1;
  }
  return count;
}

function baseName(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '').replace(/\.pbn$/i, '');
}

/** 根据 PBN 标签或文件名推导轮次标题 */
export function deriveRoundTitle(file: ImportedFile, boards: Board[]): string {
  const roundTag = boards.map((b) => getTag(b, 'round')).find((v) => v && v.trim());
  const base = baseName(file.name);
  if (roundTag) {
    const trimmed = roundTag.trim();
    const m = /^(\d+)$/.exec(trimmed);
    const result = m ? `第 ${m[1]} 轮` : trimmed;
    if (boards.length === 0) return result;
    const room = getTag(boards[0]!, 'room');
    return room ? `${result} · ${room}` : result;
  }
  return base || '导入牌局';
}

function deriveRoundSubtitle(file: ImportedFile, boards: Board[]): string {
  const date = boards.map((b) => getTag(b, 'date')).find((v) => v && v.trim());
  const event = boards.map((b) => getTag(b, 'event')).find((v) => v && v.trim());
  const parts = [event, date, baseName(file.name)].filter(Boolean);
  return parts.join(' · ');
}

/**
 * 后台导入：把若干 PBN 文本导入到指定牌集（可新建阶段 / 轮次）。
 * 支持"每个文件独立成轮"或"合并为一轮 / 追加到已有轮次"。
 */
export function importPbn(options: ImportOptions): ImportResult {
  const db = getDb();
  const errors: string[] = [];
  const diagnostics: ImportResult['diagnostics'] = [];
  const collection = db.prepare('SELECT id, title FROM collections WHERE id = ?').get(options.collectionId) as { id: number; title: string } | undefined;
  if (!collection) throw new Error('目标牌集不存在');

  if (!options.files.length) throw new Error('没有待导入的 PBN 文件');

  const result: ImportResult = {
    collectionId: options.collectionId,
    stageId: 0,
    roundIds: [],
    boardsInserted: 0,
    filesProcessed: 0,
    diagnostics,
    errors,
  };

  return withTransaction((tx) => {
    let stageId = options.stageId ?? null;
    if (options.roundId) {
      const round = tx.prepare('SELECT id, stage_id FROM rounds WHERE id = ? AND collection_id = ?').get(options.roundId, options.collectionId) as { id: number; stage_id: number } | undefined;
      if (!round) throw new Error('目标轮次不存在');
      result.roundIds.push(round.id);
      result.stageId = round.stage_id;
    } else {
      const stageTitle = options.stageTitle?.trim() || deriveStageTitle(options.roundTitle);
      if (!stageId) stageId = ensureStage(tx, options.collectionId, stageTitle);
      result.stageId = stageId;
    }

    const onePerFile = options.oneRoundPerFile !== false && !options.roundId;
    let sharedRoundId = options.roundId ?? null;

    for (let i = 0; i < options.files.length; i += 1) {
      const file = options.files[i]!;
      let boards: Board[];
      try {
        const parsed = parsePbn(file.content);
        boards = parsed.boards;
        for (const d of parsed.diagnostics) {
          if (d.level === 'error' || d.level === 'warn') {
            diagnostics.push({ file: file.name, level: d.level, message: d.message });
          }
        }
      } catch (error) {
        errors.push(`${file.name}：解析失败（${error instanceof Error ? error.message : String(error)}）`);
        continue;
      }
      if (boards.length === 0) {
        errors.push(`${file.name}：未解析到任何牌局`);
        continue;
      }

      let roundId: number;
      if (onePerFile) {
        const title = options.files.length === 1 && options.roundTitle?.trim()
          ? options.roundTitle.trim()
          : deriveRoundTitle(file, boards);
        roundId = createRound(tx, options.collectionId, stageId!, title, deriveRoundSubtitle(file, boards), file.name);
        result.roundIds.push(roundId);
      } else {
        if (!sharedRoundId) {
          const title = options.roundTitle?.trim() || (options.files.length === 1 ? deriveRoundTitle(file, boards) : '导入牌局');
          const first = options.files[0]!;
          const allBoards = options.files.flatMap((f) => {
            try { return parsePbn(f.content).boards; } catch { return []; }
          });
          sharedRoundId = createRound(tx, options.collectionId, stageId!, title, deriveRoundSubtitle(first, allBoards), options.files.map((f) => f.name).join(', '));
          result.roundIds.push(sharedRoundId);
        }
        roundId = sharedRoundId;
      }

      const inserted = insertBoards(tx, options.collectionId, roundId, boards);
      result.boardsInserted += inserted;
      result.filesProcessed += 1;
    }

    if (result.boardsInserted === 0) {
      errors.push('没有写入任何牌局');
    }
    return result;
  });
}

function deriveStageTitle(roundTitle?: string): string {
  return roundTitle?.trim() ? '导入牌局' : '牌局';
}

/** 删除轮次（连同其中牌局） */
export function deleteRound(roundId: number): void {
  getDb().prepare('DELETE FROM rounds WHERE id = ?').run(roundId);
}

/** 删除阶段（连同其下轮次与牌局） */
export function deleteStage(stageId: number): void {
  getDb().prepare('DELETE FROM stages WHERE id = ?').run(stageId);
}

/* ------------------------------- 种子数据 ------------------------------- */

export interface SeedManifestRound {
  title: string;
  subtitle?: string;
  file: string;
}
export interface SeedManifestStage {
  title: string;
  description?: string;
  rounds: SeedManifestRound[];
}
export interface SeedManifestCollection extends NewCollectionInput {
  slug: string;
  stages: SeedManifestStage[];
}
export interface SeedManifest {
  source: string;
  fetchedAt: string;
  collections: SeedManifestCollection[];
}

export function resolveSeedDir(): string | null {
  const candidates = [
    process.env.SEED_DIR ? path.resolve(process.env.SEED_DIR) : null,
    path.join(process.cwd(), 'seed'),
    path.join(process.cwd(), '..', 'seed'),
  ].filter(Boolean) as string[];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  }
  return null;
}

/** 把 seed/manifest.json 中的赛事写入数据库（默认跳过已存在的 slug） */
export function seedFromManifest(options?: { force?: boolean }): { collectionsCreated: number; boardsInserted: number; skipped: boolean } {
  const dir = resolveSeedDir();
  if (!dir) return { collectionsCreated: 0, boardsInserted: 0, skipped: true };
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as SeedManifest;
  const db = getDb();

  let collectionsCreated = 0;
  let boardsInserted = 0;

  for (const col of manifest.collections) {
    const existing = db.prepare('SELECT id FROM collections WHERE slug = ?').get(col.slug) as { id: number } | undefined;
    if (existing && !options?.force) continue;
    if (existing && options?.force) {
      db.prepare('DELETE FROM collections WHERE id = ?').run(existing.id);
    }

    withTransaction((tx) => {
      const collectionId = createCollection(
        {
          title: col.title,
          slug: col.slug,
          subtitle: col.subtitle,
          description: col.description,
          kind: col.kind ?? 'event',
          category: col.category ?? '经典赛事',
          location: col.location,
          startDate: col.startDate,
          endDate: col.endDate,
          sourceUrl: col.sourceUrl,
          accent: col.accent,
          isPublic: col.isPublic !== false,
          sortOrder: col.sortOrder ?? 100 + collectionsCreated,
        },
        tx,
      );
      collectionsCreated += 1;

      for (const stage of col.stages) {
        const stageId = ensureStage(tx, collectionId, stage.title, stage.description ?? '');
        for (const round of stage.rounds) {
          const filePath = path.join(dir, 'pbn', round.file);
          if (!fs.existsSync(filePath)) continue;
          const content = fs.readFileSync(filePath, 'utf8');
          const { boards } = parsePbn(content);
          const roundId = createRound(tx, collectionId, stageId, round.title, round.subtitle ?? '', round.file);
          boardsInserted += insertBoards(tx, collectionId, roundId, boards);
        }
      }
    });
  }

  setSetting('seeded_at', nowIso());
  return { collectionsCreated, boardsInserted, skipped: false };
}

/** 首次访问时自动建库并从 seed 导入；每次访问保证「默认牌集」存在（幂等） */
export function ensureSeeded(): void {
  const db = getDb();
  const seeded = db.prepare('SELECT value FROM settings WHERE key = ?').get('seeded_at') as { value: string } | undefined;
  if (!seeded) {
    const countRow = db.prepare('SELECT COUNT(*) AS n FROM collections').get() as { n: number };
    const dir = resolveSeedDir();
    if (Number(countRow.n) === 0 && dir) {
      seedFromManifest();
    } else {
      setSetting('seeded_at', nowIso());
    }
  }
  ensureDefaultCollection(db);
  ensureUploadCollection(db);
}
