import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
