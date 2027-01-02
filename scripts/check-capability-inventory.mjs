#!/usr/bin/env node
/**
 * 能力基线清单自检：校验 capability-inventory.json 的字段、证据文件是否存在，并汇总完成度。
 * 用法：node scripts/check-capability-inventory.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'docs/designs/D-001-practice-ground/capability-inventory.json');
const statuses = new Set(['done', 'partial', 'missing']);
const sources = new Set(['bridgebidder', 'redeal']);

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const problems = [];
const ids = new Set();
for (const row of data.features ?? []) {
  for (const field of ['id', 'source', 'capability', 'hayato', 'design', 'status', 'gap', 'milestone']) {
    if (typeof row[field] !== 'string' || !row[field].trim()) problems.push(`${row.id ?? '?'} 缺字段 ${field}`);
  }
  if (ids.has(row.id)) problems.push(`重复 id: ${row.id}`);
  ids.add(row.id);
  if (!sources.has(row.source)) problems.push(`${row.id} 未知 source: ${row.source}`);
  if (!statuses.has(row.status)) problems.push(`${row.id} 未知 status: ${row.status}`);
  if (!Array.isArray(row.evidence) || row.evidence.length === 0) problems.push(`${row.id} 缺 evidence`);
  for (const rel of row.evidence ?? []) {
    if (!fs.existsSync(path.join(ROOT, rel))) problems.push(`${row.id} 证据不存在: ${rel}`);
  }
}

const summary = {};
for (const row of data.features ?? []) {
  summary[row.source] ??= { done: 0, partial: 0, missing: 0, total: 0 };
  summary[row.source][row.status] += 1;
  summary[row.source].total += 1;
}
const all = { done: 0, partial: 0, missing: 0, total: 0 };
for (const s of Object.values(summary)) for (const k of Object.keys(all)) all[k] += s[k] ?? 0;
const pct = (n, total) => (total === 0 ? '0%' : `${Math.round((n / total) * 100)}%`);

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ summary, all, problems }, null, 2));
} else {
  console.log(`能力清单：${data.features.length} 条（来源核对：${data.sources.bridgebidder.commit} / ${data.sources.redeal.ref}）`);
  for (const [src, s] of Object.entries(summary)) {
    console.log(`- ${src}: ${s.total} 条 — done ${s.done} (${pct(s.done, s.total)}) / partial ${s.partial} (${pct(s.partial, s.total)}) / missing ${s.missing} (${pct(s.missing, s.total)})`);
  }
  console.log(`- 合计: ${all.total} 条 — done ${all.done} (${pct(all.done, all.total)}) / partial ${all.partial} (${pct(all.partial, all.total)}) / missing ${all.missing} (${pct(all.missing, all.total)})`);
  if (problems.length > 0) {
    console.error(`\n发现 ${problems.length} 个问题：`);
    for (const p of problems.slice(0, 40)) console.error(`  - ${p}`);
  } else {
    console.log('\n✅ 字段与证据路径检查通过');
  }
}
process.exit(problems.length > 0 ? 1 : 0);
