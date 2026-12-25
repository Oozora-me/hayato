import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS spaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id INTEGER,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'event',
  category TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT 'emerald',
  is_public INTEGER NOT NULL DEFAULT 1,
  allow_upload INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_stages_collection ON stages(collection_id);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stage_id INTEGER NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_file TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_rounds_stage ON rounds(stage_id);
CREATE INDEX IF NOT EXISTS idx_rounds_collection ON rounds(collection_id);

CREATE TABLE IF NOT EXISTS boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  round_id INTEGER REFERENCES rounds(id) ON DELETE SET NULL,
  board_no INTEGER NOT NULL DEFAULT 0,
  room TEXT NOT NULL DEFAULT '',
  table_no TEXT NOT NULL DEFAULT '',
  contract TEXT NOT NULL DEFAULT '',
  declarer TEXT NOT NULL DEFAULT '',
  result INTEGER,
  ns_score INTEGER,
  scoring TEXT NOT NULL DEFAULT '',
  dealer TEXT NOT NULL DEFAULT 'N',
  vulnerable TEXT NOT NULL DEFAULT 'None',
  ns_names TEXT NOT NULL DEFAULT '',
  ew_names TEXT NOT NULL DEFAULT '',
  has_play INTEGER NOT NULL DEFAULT 0,
  pbn TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_boards_round ON boards(round_id);
CREATE INDEX IF NOT EXISTS idx_boards_collection ON boards(collection_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS page_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  visitor TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at);
`;

/** 轻量迁移：表存在但缺少列时补上（SQLite 不支持 ADD COLUMN IF NOT EXISTS） */
function ensureColumn(db: DatabaseSync, table: string, column: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

export interface SpaceSeed {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  /** 默认归属规则说明（仅种子/迁移使用） */
  sortOrder: number;
  isPublic: boolean;
}

/** 内置默认空间（幂等）：后续账号体系可在此基础上做空间权限授权 */
export const DEFAULT_SPACES: SpaceSeed[] = [
  {
    slug: 'pro-events',
    title: '专业赛事空间',
    subtitle: '国际与国内正式赛事牌谱',
    description: 'USBC、百慕大杯、威尼斯杯、Vanderbilt、Spingold 等公开赛事档案，以及正式线下赛事牌局。',
    sortOrder: 0,
    isPublic: true,
  },
  {
    slug: 'oozora',
    title: 'Oozora空间',
    subtitle: '个人整理、教学牌例与牌友上传',
    description: 'Oozora 整理的复盘牌例、教学牌局，以及牌友通过本地牌库上传分享的牌局。',
    sortOrder: 1,
    isPublic: true,
  },
  {
    slug: 'hegong',
    title: '合工之家空间',
    subtitle: '合肥工人文化宫桥牌活动',
    description: '合肥工人文化宫的桥牌活动、线下牌局与教学牌例。',
    sortOrder: 2,
    isPublic: true,
  },
];

/** 合工之家 = 合肥工人文化宫：修正旧版默认文案（仅恢复仍为旧默认值的记录，不覆盖后台编辑） */
const LEGACY_HEGONG_SUBTITLE = '合工桥牌社群与线下活动';
const LEGACY_HEGONG_DESCRIPTION = '合工大校友与桥牌社群的线下牌局、练习赛与教学牌例。';

/** 旧数据首次升级时的默认归属（之后后台可自由调整，不会被覆盖） */
function backfillCollectionSpaces(db: DatabaseSync): void {
  const spaceId = (slug: string): number | null => {
    const row = db.prepare('SELECT id FROM spaces WHERE slug = ?').get(slug) as { id: number } | undefined;
    return row ? row.id : null;
  };
  const pro = spaceId('pro-events');
  const oozora = spaceId('oozora');
  const hegong = spaceId('hegong');
  if (hegong !== null) {
    db.prepare("UPDATE collections SET space_id = ? WHERE space_id IS NULL AND (slug = 'jingkai-261220' OR slug LIKE 'jingkai-%')").run(hegong);
  }
  if (oozora !== null) {
    db.prepare("UPDATE collections SET space_id = ? WHERE space_id IS NULL AND (slug IN ('default', 'uploads') OR kind IN ('set', 'teaching'))").run(oozora);
  }
  if (pro !== null) {
    db.prepare('UPDATE collections SET space_id = ? WHERE space_id IS NULL').run(pro);
  }
}

/** 保证三个内置空间存在（幂等，不覆盖管理员后续改动） */
export function ensureDefaultSpaces(db: DatabaseSync = getDb()): void {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO spaces (slug, title, subtitle, description, is_public, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const s of DEFAULT_SPACES) {
    insert.run(s.slug, s.title, s.subtitle, s.description, s.isPublic ? 1 : 0, s.sortOrder);
  }
  const hegong = DEFAULT_SPACES.find((s) => s.slug === 'hegong');
  if (hegong) {
    db.prepare(
      'UPDATE spaces SET subtitle = ?, description = ? WHERE slug = ? AND subtitle = ? AND description = ?',
    ).run(hegong.subtitle, hegong.description, hegong.slug, LEGACY_HEGONG_SUBTITLE, LEGACY_HEGONG_DESCRIPTION);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __bridgeDeckDb: { db: DatabaseSync; path: string } | undefined;
}

export function databasePath(): string {
  return process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bridge.db');
}

/** 获取（并在首次调用时初始化）SQLite 连接；开发模式 HMR 下复用同一实例 */
export function getDb(): DatabaseSync {
  const target = databasePath();
  const cached = globalThis.__bridgeDeckDb;
  if (cached && cached.path === target) return cached.db;

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  ensureColumn(db, 'collections', 'category', "category TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'collections', 'allow_upload', 'allow_upload INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'collections', 'space_id', 'space_id INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_collections_space ON collections(space_id)');
  ensureDefaultSpaces(db);
  backfillCollectionSpaces(db);
  // 为老数据补齐分类（可被后台修改覆盖）
  db.exec(`
    UPDATE collections SET category = CASE
      WHEN kind = 'teaching' THEN '教学牌例'
      WHEN kind = 'set' THEN '个人牌集'
      ELSE '经典赛事'
    END
    WHERE category = ''
  `);
  globalThis.__bridgeDeckDb = { db, path: target };
  return db;
}

/** 仅测试用：重置全局连接缓存 */
export function resetDbCache(): void {
  globalThis.__bridgeDeckDb = undefined;
}

export function getSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** 在事务中执行函数；出错自动回滚 */
export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}
