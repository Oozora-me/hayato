// bridge-dds 1.4.0 的 dist/api.js 使用 ESM 语法但 import 路径缺少 .js 扩展名，
// Node 解析失败（浏览器 bundler 可容忍）。安装后补上扩展名即可在 Node/bench 加载 WASM。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let dir;
try {
  dir = path.dirname(require.resolve('bridge-dds/package.json'));
} catch {
  process.exit(0);
}
const api = path.join(dir, 'dist/api.js');
if (fs.existsSync(api)) {
  const src = fs.readFileSync(api, 'utf8');
  const next = src.replace('from "./lib/dds";', 'from "./lib/dds.js";');
  if (next !== src) {
    fs.writeFileSync(api, next);
    console.log('[fix-bridge-dds] patched dist/api.js import extension');
  }
}
