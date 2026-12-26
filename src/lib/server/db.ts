import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './passwords';
import { runMigrations } from './migrations';

export const DEFAULT_ADMIN_USERNAME = 'admin';

/**
 * 内置站点管理员账号（幂等）：
 * 用户名 ADMIN_USERNAME（默认 admin），密码沿用现有 ADMIN_PASSWORD（本地默认 bridge-admin）。
 * 与 /admin 的密码应急入口并存；已存在任意管理员账号时不覆盖。
 */
function ensureBuiltinAdmin(db: DatabaseSync): void {
  const existing = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as { id: number } | undefined;
  if (existing) return;
  const desired = (process.env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME).trim().toLowerCase() || DEFAULT_ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim() ? process.env.ADMIN_PASSWORD.trim() : 'bridge-admin';
  let username = desired;
  let n = 1;
  while (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
    n += 1;
    username = `${desired}${n}`;
  }
  db.prepare(
    "INSERT INTO users (username, phone, display_name, password_hash, role, status, created_at) VALUES (?, NULL, ?, ?, 'admin', 'active', ?)",
  ).run(username, '站点管理员', hashPassword(password), nowIso());
}

declare global {
  // eslint-disable-next-line no-var
  var __bridgeDeckDb: { db: DatabaseSync; path: string } | undefined;
}

export function databasePath(): string {
  return process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bridge.db');
}

/** 获取（并在首次调用时初始化）SQLite 连接；Schema 变更统一由 db/migrations/*.sql 管理 */
export function getDb(): DatabaseSync {
  const target = databasePath();
  const cached = globalThis.__bridgeDeckDb;
  if (cached && cached.path === target) return cached.db;

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  ensureBuiltinAdmin(db);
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
