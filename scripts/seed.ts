/**
 * 从 seed/manifest.json + seed/pbn/ 初始化 SQLite 数据库（赛事存档）。
 * 用法：npm run seed            （跳过已存在的牌集）
 *       npm run seed -- --force（删除并重建种子牌集）
 */
import { seedFromManifest } from '../src/lib/server/importer';
import { databasePath } from '../src/lib/server/db';

const force = process.argv.includes('--force');
const started = Date.now();
console.log(`数据库：${databasePath()}`);
console.log(force ? '强制重建种子牌集…' : '导入种子牌集（跳过已存在）…');
const result = seedFromManifest({ force });
console.log(
  result.skipped
    ? '未找到 seed/manifest.json，跳过。'
    : `完成：新建牌集 ${result.collectionsCreated} 个，写入牌局 ${result.boardsInserted} 条，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`,
);
