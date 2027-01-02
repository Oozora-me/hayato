#!/usr/bin/env node
/**
 * 准备 BridgeBidder 对拍语料（只落到本仓库 .cache/bb-corpus/，不入库）。
 * 说明：BridgeBidder 仓库没有 LICENSE 文件，因此这里只在本地克隆并转换成 JSON 供评测使用，
 * 不把它的场景文件或体系文件拷进 hayato 仓库。
 *
 * 用法：
 *   node scripts/fetch-bb-corpus.mjs                 # 克隆到 .cache/bb-corpus/bridgebidder 并转换
 *   node scripts/fetch-bb-corpus.mjs --update        # 已有克隆时 git pull --depth 1 更新
 *   node scripts/fetch-bb-corpus.mjs --from <dir>    # 使用本地已有克隆
 *   node scripts/fetch-bb-corpus.mjs --dest <dir>    # 自定义缓存目录
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_URL = 'https://github.com/eyalbenzvi/BridgeBidder.git';

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const fromDir = arg('--from');
const update = process.argv.includes('--update');
const destRoot = path.resolve(ROOT, arg('--dest') ?? '.cache/bb-corpus');
const repoDir = fromDir ? path.resolve(fromDir) : path.join(destRoot, 'bridgebidder');

function ensureRepo() {
  if (fromDir) {
    if (!fs.existsSync(path.join(fromDir, 'tests/data'))) {
      throw new Error(`--from 目录里没有 tests/data：${fromDir}`);
    }
    return;
  }
  fs.mkdirSync(destRoot, { recursive: true });
  if (!fs.existsSync(path.join(repoDir, '.git'))) {
    console.log(`克隆 ${REPO_URL} -> ${repoDir}`);
    execFileSync('git', ['clone', '--depth', '1', REPO_URL, repoDir], { stdio: 'inherit' });
  } else if (update) {
    console.log('更新已有克隆…');
    execFileSync('git', ['-C', repoDir, 'pull', '--depth', '1', '--ff-only'], { stdio: 'inherit' });
  }
}

function convert() {
  const dataDir = path.join(repoDir, 'tests/data');
  if (!fs.existsSync(dataDir)) throw new Error(`找不到测试数据目录：${dataDir}`);
  const all = [];
  for (const name of fs.readdirSync(dataDir).filter((f) => f.endsWith('.yaml')).sort()) {
    const text = fs.readFileSync(path.join(dataDir, name), 'utf8');
    const parsed = parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed?.scenarios ?? parsed?.cases ?? [];
    for (const scenario of list) {
      if (!scenario || typeof scenario !== 'object') continue;
      all.push({ ...scenario, _file: name.replace(/\.yaml$/, '') });
    }
  }
  const out = path.join(destRoot, 'bb-scenarios.json');
  fs.mkdirSync(destRoot, { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(all, null, 2)}\n`);
  console.log(`已生成 ${out}（${all.length} 个场景，来自 ${path.dirname(dataDir)}）`);
  console.log('在仓库根目录运行：npm run analyze:gaps   （会自动读取 .cache/bb-corpus/bb-scenarios.json）');
}

ensureRepo();
convert();
