#!/usr/bin/env bash
# 重新录制并发布首页「使用视频」：
#   1) 确认本地 dev 已启动（默认 http://127.0.0.1:3100）
#   2) node scripts/record-tutorial.cjs 录制 webm
#   3) ffmpeg 转码为 public/tutorial/hayato-tour.mp4 并生成封面
#   4) 写入 public/tutorial/manifest.json（带内容哈希，自动绕过浏览器/nginx 缓存）
#
# 用法：bash scripts/record-tutorial.sh
# 可选环境变量：TUTORIAL_BASE_URL / PLAYWRIGHT_CHROME / PLAYWRIGHT_MODULE_DIR / FFMPEG / POSTER_AT
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"
FFMPEG="${FFMPEG:-ffmpeg}"
POSTER_AT="${POSTER_AT:-37.4}"
RAW="tmp/video/hayato-tour-raw.webm"
OUT_DIR="public/tutorial"
MP4="$OUT_DIR/hayato-tour.mp4"
POSTER="$OUT_DIR/hayato-tour-poster.jpg"

if ! curl -fsS --noproxy "*" --max-time 5 "${TUTORIAL_BASE_URL:-http://127.0.0.1:3100}/" >/dev/null 2>&1; then
  echo "本地服务未响应：${TUTORIAL_BASE_URL:-http://127.0.0.1:3100}，请先 npm run dev" >&2
  exit 1
fi

node scripts/record-tutorial.cjs

mkdir -p "$OUT_DIR"
"$FFMPEG" -y -loglevel error -i "$RAW" \
  -vf "fps=25,scale=1280:720,format=yuv420p" \
  -c:v libx264 -crf 23 -movflags +faststart -an "$MP4"
"$FFMPEG" -y -loglevel error -ss "$POSTER_AT" -i "$MP4" -frames:v 1 -q:v 3 "$POSTER"

HASH="$(node -e "const c=require('crypto'),f=require('fs');console.log(c.createHash('sha256').update(f.readFileSync(process.argv[1])).digest('hex').slice(0,8))" "$MP4")"
node -e "
const fs = require('fs');
const hash = process.argv[1];
fs.writeFileSync('public/tutorial/manifest.json', JSON.stringify({
  video: '/tutorial/hayato-tour.mp4?v=' + hash,
  poster: '/tutorial/hayato-tour-poster.jpg?v=' + hash,
  updatedAt: new Date().toISOString(),
}, null, 2) + '\n');
" "$HASH"

echo "已更新：${MP4}（$(du -h "$MP4" | cut -f1)）、${POSTER}、public/tutorial/manifest.json（v=${HASH}）"
echo "请提交 public/tutorial 下的变更并部署。"
