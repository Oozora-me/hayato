# 部署与运维手册

> 最后更新：2026-12-28（每日自动备份、数据目录权限、空间新建删除与微信打赏）

## 环境总览

| 环境 | 地址 | 服务器目录 | systemd / 端口 | 数据库 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 本地 | `http://127.0.0.1:3100` | 本仓库 | `tmp/dev-start.sh` / 3100 | `data/bridge.db` | 开发与本地 E2E |
| 预发布 stg | `https://hayato-stg.oozora.top` | `/www/wwwroot/hayato-stg` | `hayato-stg` / 127.0.0.1:3101 | `/www/wwwroot/hayato-stg/data/bridge.db` | 与 prod 完全独立；nginx 加 `noindex`；上线前必经 |
| 生产 prod | `https://hayato.oozora.top` | `/www/wwwroot/hayato` | `hayato` / 127.0.0.1:3100 | `/www/wwwroot/hayato/data/bridge.db` | 仅接受 stg 验证通过的 `main` |

- 服务器：阿里云 ECS `root@47.100.51.219`（2 vCPU / 1.8GB / 40GB），Node `/www/server/nodejs/v22.20.0/bin`，nginx 配置目录 `/www/server/panel/vhost/nginx/`，证书 `/www/server/panel/vhost/cert/<domain>/`。
- stg 与 prod 是**独立目录、独立 `.env`、独立 SQLite 数据库、独立 systemd 服务**；发布代码不会覆盖对端 `.env` 与数据。stg 初始数据库来自 prod 的一致性快照，之后互不干扰，可定期重新从 prod 快照刷新。
- 管理员账号：内置 `admin`（可用 `ADMIN_USERNAME` 修改），密码沿用 `ADMIN_PASSWORD`（本地默认 `bridge-admin`）；`/admin` 管理员密码应急登录校验通过后签发内置管理员账号的真实 `hayato_session` 会话；旧 `bd_admin` Cookie 不再生效并会被清理。

## 分支与发布流程（强制）

1. 从最新 `main` 切分支：`feat/<name>` / `fix/<name>` / `docs/<name>` / `chore/<name>`，不要在 `main` 直接开发。
2. 更新功能文档 `docs/features/F-xxx-*.md`、`docs/releases/vX.md`、必要时 ADR；更新 `src/lib/changelog.ts`（`CURRENT_VERSION` + `CHANGELOG` 条目）。
3. 本地：`npm run typecheck && npm test`；涉及 UI/接口跑本地 E2E（`E2E_BASE_URL=http://127.0.0.1:3100`，注册写流程加 `E2E_ALLOW_REGISTER=1`）；`SMOKE_NO_PROXY=1 npm run smoke`。
4. 提交并推送功能分支：`git add ... && git commit -m "feat: ..." && git push origin <branch>`。
5. 部署到 **stg**（见下）并在 stg 跑 smoke + 完整 E2E（含注册审核/上传）；通过后才合并 `main`。
6. 合并 `main` 并推送；部署到 **prod**（先备份），跑 prod smoke + E2E（`E2E_ALLOW_REGISTER` 不开启，避免在生产创建测试账号）；核对数据量。

## 数据库迁移与备份约定

- Schema / 数据迁移**只允许**通过 `db/migrations/v<major>_<seq>_<name>.sql` 文件交付；已发布迁移不可修改，只能追加新文件；禁止在 TS 代码里写建表/加列/一次性回填 SQL（内置管理员账号引导除外，因为密码哈希依赖运行时环境变量）。
- `getDb()` 启动/首次连接时自动执行未应用迁移并记录在 `schema_migrations`；每个文件在独立事务中执行，失败回滚并抛错（阻止启动）。运行需要 `db/migrations/` 目录随应用上传。
- 备份：在对应环境执行 `npm run backup`（`VACUUM INTO` → `data/backups/bridge-YYYYMMDDHHMMSS.db`，文件权限自动 `600`），并记录 `collections / boards / rounds / stages` 数量；部署后核对数量不变。备份文件不入库、不覆盖旧文件。
- 权限：`data/` 与 `data/backups/` 目录为 `700`（owner `www`），`bridge.db*` 与备份文件为 `600`；`.env` 为 `600`。备份含用户手机号与密码哈希，禁止放宽为全局可读。
- 自动备份：prod 已配置 root crontab 每日 04:20 以 `runuser -u www` 执行 `node scripts/backup-db.mjs`，日志 `/www/wwwlogs/hayato-backup.log`。上线前仍建议手动执行一次并把最新备份 `scp` 到本地留一份异地副本（例如 `tmp/prod-backups/`），并用 `PRAGMA integrity_check` 校验可打开。
- 新增迁移时至少在两种库上验证：①全新空库；②旧版本库副本（如 v0 快照升级到 v1）。

## 本地开发

- 启动：`bash tmp/dev-start.sh`（已 `unset NODE_OPTIONS BASH_ENV ENV`，避免 safe-delete shim 把 Next dev 的 `.next/dev` 清理弄崩）；默认 `127.0.0.1:3100`。
- 若 `.next/dev` 异常：停 dev → `rm -rf .next/dev` → 重启。`next build` 与 dev 共用 `.next`，构建前先停 dev。
- 本地 `.env.local` 配置 `ADMIN_PASSWORD`、AI/识图 Key 等；`.env.example` 为模板；不提交 `.env*`。

## 上传代码（stg / prod 通用，排除运行数据）

```bash
# 本地仓库根目录执行；STG_DIR 或 PROD_DIR 按环境替换
COPYFILE_DISABLE=1 tar -czf - \
  --exclude='./node_modules' --exclude='./.next' --exclude='./data' \
  --exclude='./tmp' --exclude='./.git' --exclude='./.env*' \
  --exclude='./.workbuddy' --exclude='./.DS_Store' --exclude='./tests-e2e' . \
  | ssh root@47.100.51.219 "cd /www/wwwroot/hayato-stg && tar -xzf - ; find . -name '._*' -delete"
# 注意：必须包含 db/migrations/ 与 scripts/；不要排除 db
```

## 预发布环境 stg 部署与验证

```bash
# 1. 备份 stg 独立库并记录数量（含迁移时必做）
ssh root@47.100.51.219 "cd /www/wwwroot/hayato-stg && PATH=/www/server/nodejs/v22.20.0/bin:\$PATH npm run backup"

# 2. 上传当前功能分支代码（EXCLUDE 列表同上；目标 /www/wwwroot/hayato-stg）
# 3. 构建并重启 stg 服务
ssh root@47.100.51.219 "cd /www/wwwroot/hayato-stg && \
  PATH=/www/server/nodejs/v22.20.0/bin:\$PATH NEXT_TELEMETRY_DISABLED=1 npm run build && \
  chown -R www:www .next public data && \
  systemctl restart hayato-stg && systemctl is-active hayato-stg"

# 4. 冒烟 + 完整 E2E（含真实注册/审核/上传；管理员密码从 stg .env 读取，不落日志）
SMOKE_BASE_URL=https://hayato-stg.oozora.top SMOKE_NO_PROXY=1 npm run smoke
E2E_BASE_URL=https://hayato-stg.oozora.top E2E_ALLOW_REGISTER=1 E2E_LIVE_AI=1 \
  E2E_ADMIN_PASSWORD="$(ssh root@47.100.51.219 "grep '^ADMIN_PASSWORD=' /www/wwwroot/hayato-stg/.env | cut -d= -f2-")" \
  npm run e2e
```

`tests-e2e/` 不上传服务器，E2E 从本地仓库针对 stg 地址运行；E2E 注册测试每次生成随机用户名/手机号。stg 数据库可接受测试数据；如需干净数据可从 prod 快照重建 stg（停 `hayato-stg`、备份旧库、重新快照、启动）。

## 生产环境 prod 部署与验证

```bash
# 0. 前提：stg 已通过验证；功能分支已合并并推送 main；本地在 main 且工作区干净

# 1. 备份 prod 并记录数量
ssh root@47.100.51.219 "cd /www/wwwroot/hayato && PATH=/www/server/nodejs/v22.20.0/bin:\$PATH npm run backup"

# 2. 上传 main 代码（目标 /www/wwwroot/hayato）
# 3. 构建、修正权限并重启
ssh root@47.100.51.219 "cd /www/wwwroot/hayato && \
  PATH=/www/server/nodejs/v22.20.0/bin:\$PATH NEXT_TELEMETRY_DISABLED=1 npm run build && \
  chown -R www:www .next public data && \
  systemctl restart hayato && systemctl is-active hayato"

# 4. 冒烟 + 关键 E2E（不创建生产测试账号；E2E_LIVE_AI 视 Key 使用）
SMOKE_BASE_URL=https://hayato.oozora.top SMOKE_NO_PROXY=1 npm run smoke
E2E_BASE_URL=https://hayato.oozora.top E2E_LIVE_AI=1 \
  E2E_ADMIN_PASSWORD="$(ssh root@47.100.51.219 "grep '^ADMIN_PASSWORD=' /www/wwwroot/hayato/.env | cut -d= -f2-")" \
  npm run e2e
```

- 部署后核对数据量（牌集/牌局/轮次/阶段）与备份前一致；检查 `/spaces`、`/boards/<id>`、`/admin`（管理员账号登录后出现「管理后台」与用户/空间/服务器状态标签）、`/login`、`/register`。
- 回滚：代码 `git checkout <上一版本>` 重新上传构建；数据库通常无需回滚（增量），必须恢复时停服务后用对应 `data/backups/bridge-*.db` 替换 `bridge.db` 并清理 `-wal/-shm` 再启动。
- 旧页面 404 chunk：重新 build 会替换 `_next/static/chunks/*`，微信缓存旧 HTML 可能引旧文件名；用户刷新/重开恢复，后续可保留上一版 chunks 缓解。

## 故障排查

- **SQLite `no such column` / `no such table`**：旧进程缓存 schema 或迁移未上传 `db/migrations`；重启服务/检查迁移文件与 `schema_migrations`。
- **登录后无管理后台入口**：确认账号 `role=admin,status=active`（默认内置 `admin`）；或使用 `/admin` 密码应急入口。
- **待审核用户不能上传**：正常行为；在「用户管理」审核通过后自动创建个人牌集。
- **staging 502 / 无法访问**：检查 `systemctl status hayato-stg`、`/www/wwwlogs/hayato-stg.error.log`、nginx 配置 `hayato-stg.oozora.top.conf` 与 3101 端口；证书位于 `/www/server/panel/vhost/cert/hayato-stg.oozora.top/`（acme.sh 自动续期，webroot `/www/wwwroot/hayato-stg`）。
- **服务器资源紧张**：管理后台「服务器状态」查看 CPU/内存/磁盘/负载与 Node 进程、SQLite 大小；也可检查 `free -m`、`df -h`、`journalctl -u hayato`。
- **环境变量**：`ADMIN_PASSWORD`、`ADMIN_USERNAME`、`COOKIE_SECURE=1`、`DATABASE_PATH`、`SEED_DIR`、AI/识图 Key；`ADMIN_SECRET` 已不再使用（可保留但不会参与会话签名）；勿提交或打印明文。
- **单实例约束**：内存限流、图形验证码与服务端会话依赖单进程；SQLite 仅适合单实例，扩多实例前先规划 PostgreSQL + Redis。
