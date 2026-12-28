#!/usr/bin/env node
/**
 * 数据库安全备份：使用 SQLite VACUUM INTO 生成一致性快照（含 WAL 中未落盘数据），
 * 默认保存到 data/backups/bridge-YYYYMMDDHHMMSS.db；不修改原数据库。
 *
 * 用法：
 *   npm run backup
 *   DATABASE_PATH=/www/wwwroot/hayato/data/bridge.db BACKUP_DIR=/www/wwwroot/hayato/data/backups npm run backup
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const source = process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'bridge.db');
if (!fs.existsSync(source)) {
  console.error(`找不到数据库文件：${source}`);
  process.exit(1);
}
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const dir = process.env.BACKUP_DIR || path.join(path.dirname(source), 'backups');
fs.mkdirSync(dir, { recursive: true });
const target = path.join(dir, `bridge-${stamp}.db`);
if (fs.existsSync(target)) {
  console.error(`备份文件已存在：${target}`);
  process.exit(1);
}

const db = new DatabaseSync(source);
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
// 备份包含用户手机号/密码哈希等敏感数据，仅允许运行用户读取
fs.chmodSync(target, 0o600);
const counts = db
  .prepare(
    `SELECT
      (SELECT COUNT(*) FROM collections) AS collections,
      (SELECT COUNT(*) FROM boards) AS boards,
      (SELECT COUNT(*) FROM rounds) AS rounds,
      (SELECT COUNT(*) FROM stages) AS stages`,
  )
  .get();
db.close();
const size = fs.statSync(target).size;
console.log(`已备份：${target}（${(size / 1024 / 1024).toFixed(2)} MB）`);
console.log(`数据量：${JSON.stringify(counts)}`);
