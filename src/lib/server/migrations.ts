import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export interface SqlMigration {
  version: string;
  file: string;
  sql: string;
}

function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function migrationsDir(): string {
  return process.env.MIGRATIONS_DIR || path.join(process.cwd(), 'db', 'migrations');
}

/** 读取 db/migrations/*.sql 并按版本文件名自然排序（v0_01、v0_02、v1_01 …） */
export function listMigrations(dir = migrationsDir()): SqlMigration[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((file) => ({
      version: file.replace(/\.sql$/i, ''),
      file,
      sql: fs.readFileSync(path.join(dir, file), 'utf8'),
    }));
}

/**
 * 按顺序执行尚未应用的 SQL 迁移，并在同一事务内记录到 schema_migrations。
 * 已应用的迁移文件不可修改；新增数据库变更请追加新的版本化 SQL 文件。
 */
export function runMigrations(db: DatabaseSync, dir = migrationsDir()): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);
  const rows = db.prepare('SELECT version FROM schema_migrations').all() as unknown as { version: string }[];
  const applied = new Set(rows.map((r) => r.version));
  const newlyApplied: string[] = [];
  for (const migration of listMigrations(dir)) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, nowIso());
      db.exec('COMMIT');
      newlyApplied.push(migration.version);
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* ignore rollback failure */
      }
      throw new Error(`数据库迁移 ${migration.version} 失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return newlyApplied;
}

export function appliedMigrations(db: DatabaseSync): string[] {
  try {
    const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version ASC').all() as unknown as { version: string }[];
    return rows.map((r) => r.version);
  } catch {
    return [];
  }
}
