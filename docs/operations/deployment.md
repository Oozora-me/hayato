# 部署与运维手册

> 适用环境：阿里云 ECS 单机（2 vCPU / 1.8GB / 40GB），`root@47.100.51.219`，目录 `/www/wwwroot/hayato`，systemd 服务 `hayato`，Node `/www/server/nodejs/v22.20.0/bin`，线上 `https://hayato.oozora.top`。

## 本地开发

- 启动：`npm run dev`（默认 `127.0.0.1:3100`）。
- 本机如遇 Next dev `.next/dev` 删除异常：`tmp/dev-start.sh` 内 `unset NODE_OPTIONS BASH_ENV ENV` 后 exec Node/Next。
- 避免 `networkidle` 等待（dev 长连接）；E2E 使用 `load` + 固定等待。

## 发布前检查

1. 更新 `docs/features/` 与 `src/lib/changelog.ts`（新版本号/条目）。
2. `npm run typecheck && npm test`。
3. 涉及交互/样式：本地 `npm run e2e`（`E2E_LIVE_AI=1` 可选真实 AI）。
4. 后端 / 构建验证：`npm run build`（需先停 dev，清理 `.next/dev` 后重新启动 dev）。
5. 线上先备份：`ssh root@47.100.51.219 "cd /www/wwwroot/hayato && PATH=/www/server/nodejs/v22.20.0/bin:\$PATH npm run backup"`，记录 collections/boards/rounds/stages 数量。
6. 本地提交并推送：`git push origin main`。

## 上线步骤

```bash
# 1. 上传源码（排除构建产物、数据、开发目录、E2E；不要覆盖 data）
COPYFILE_DISABLE=1 tar -czf - \
  --exclude='./node_modules' --exclude='./.next' --exclude='./data' \
  --exclude='./tmp' --exclude='./.git' --exclude='./.env*' \
  --exclude='./.workbuddy' --exclude='./.DS_Store' --exclude='./tests-e2e' . \
  | ssh root@47.100.51.219 "cd /www/wwwroot/hayato && tar -xzf - ; find . -name '._*' -delete"

# 2. 线上构建并重启
ssh root@47.100.51.219 "cd /www/wwwroot/hayato && \
  PATH=/www/server/nodejs/v22.20.0/bin:\$PATH NEXT_TELEMETRY_DISABLED=1 npm run build && \
  chown -R www:www .next public data && \
  systemctl restart hayato && systemctl is-active hayato"
```

## 上线后验证

```bash
SMOKE_BASE_URL=https://hayato.oozora.top SMOKE_NO_PROXY=1 npm run smoke
# 关键烟测通过后，可按需跑线上 E2E（tests-e2e 不上传服务器）
E2E_BASE_URL=https://hayato.oozora.top E2E_LIVE_AI=1 npm run e2e
```

核对数据量未异常变化；检查 `/spaces`、`/boards/<id>`、`/admin`、`/library` 可用。

## 回滚

- 代码：`git checkout <上一版本>` 后重新执行上传 + 构建 + 重启。
- 数据：SQLite 只做增量迁移，通常无需回滚数据；若必须恢复，停止服务后用 `data/backups/bridge-*.db` 替换 `data/bridge.db`（同时清理 `-wal/-shm`）再启动。
- 备份不可覆盖旧文件；保留至少近几次发布快照。

## 常见问题

- **旧页面 404 chunk**：重新 build 后旧 `_next/static/chunks/*` 被删，而微信缓存旧 HTML 仍引用旧文件名。用户强刷/重开可恢复；后续部署可保留上一版 chunks 缓解。
- **SQLite `no such column` 但代码已有迁移**：旧进程长连接缓存 schema；重启服务即可。
- **环境变量**：`ADMIN_PASSWORD`、`ADMIN_SECRET`、`COOKIE_SECURE=1`、`DATABASE_PATH`、AI/识图 Key 在服务器环境注入；勿提交 `.env*`。
- **单实例约束**：内存限流与 SQLite 仅适用于单进程；扩多实例前先规划 PostgreSQL + Redis。
