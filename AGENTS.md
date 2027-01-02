<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Hayato 项目约定（所有 AI 工具 / 贡献者必读）

## 项目与关键目录

- Next.js 16 App Router + React 19 + TypeScript + SQLite（Node 内置 `node:sqlite`），单机单进程部署；双明手 WASM 与 AI 请求在浏览器/外部 API 完成。
- `src/lib/server/`：服务端数据与业务（`db.ts` 连接与迁移入口、`migrations.ts` SQL 执行器、`access.ts` 权限与可见性、`auth.ts` 会话/管理员、`users.ts` 用户与空间管理、`queries.ts` 查询）。
- `db/migrations/`：**唯一**的数据库 Schema/数据迁移来源，版本化 SQL 文件（`v0_01_schema.sql`、`v1_01_users_permissions.sql` …）。
- `docs/`：文档体系（需求包 `designs/D-xxx-*/`、功能 `features/F-xxx`、版本 `releases/vX`、决策 `adr/`、部署 `operations/`、复盘 `postmortems/`），见 `docs/README.md`。
- `tests/`：Vitest 单元测试；`tests-e2e/`：`node:test` + `playwright-core` 浏览器 E2E；`scripts/smoke.mjs` 冒烟。
- `src/lib/changelog.ts`：更新日志数据源；`CURRENT_VERSION` 与 `CHANGELOG` 每次发版更新。
- `.workbuddy/` 为项目数据目录，不要删除；不要提交 `.env*`、`data/*.db*`、`data/backups/`、`node_modules`、`.next`、`tmp/`。

## 分支与提交

- 不再直接在 `main` 上开发。每个需求/修复从最新 `main` 切分支：
  - 功能：`feat/<short-name>`（如 `feat/user-system`）
  - 修复：`fix/<short-name>`
  - 文档/运维/杂项：`docs/<short-name>`、`chore/<short-name>`
- 分支自测 + stg 验证通过后，再合并到 `main` 并部署生产。
- 提交信息用约定式前缀：`feat:` / `fix:` / `docs:` / `chore:` / `test:`，一次提交聚焦一件事；提交前确保工作区不包含临时文件与密钥。
- 推送：`git push origin <branch>`；合入 main 后推送 main。

## 环境与发布流程（先 stg 后 prod）

| 环境 | 域名 | 服务器目录 | systemd | 端口 | 数据库 |
| --- | --- | --- | --- | --- | --- |
| 本地 | http://127.0.0.1:3100 | 本仓库 | 前台 `tmp/dev-start.sh` | 3100 | `data/bridge.db` |
| stg | https://hayato-stg.oozora.top | `/www/wwwroot/hayato-stg` | `hayato-stg` | 3101 | `/www/wwwroot/hayato-stg/data/bridge.db`（独立库，不连生产） |
| prod | https://hayato.oozora.top | `/www/wwwroot/hayato` | `hayato` | 3100 | `/www/wwwroot/hayato/data/bridge.db` |

- 服务器：`root@47.100.51.219`，Node `/www/server/nodejs/v22.20.0/bin`，nginx 配置在 `/www/server/panel/vhost/nginx/`。stg 与 prod 使用各自独立的目录、`.env`、SQLite 数据库和 systemd 服务。
- 本地开发：避免 `NODE_OPTIONS`/`BASH_ENV` 的 safe-delete shim 破坏 Next dev，统一用 `tmp/dev-start.sh`（已 `unset NODE_OPTIONS BASH_ENV ENV`）；若 `.next/dev` 异常，先停 dev、前台 `rm -rf .next/dev` 再启动。`next build` 与 dev 共用 `.next`，构建前需停 dev，构建后再启动。
- **发版顺序**：改代码/测试/文档/changelog → 提交到功能分支 → 推分支 → 部署到 stg（如含迁移先备份 stg 库）→ 在 stg 运行 smoke + 完整 E2E（含注册审核等写流程）→ 通过后合并 `main` 并推送 → 备份 prod 库 → 部署 prod → 重新构建、`chown -R www:www .next public data`（以及新增静态/运行目录）、重启 → prod smoke + 关键 E2E。
- 部署上传时排除 `node_modules/.next/data/tmp/.git/.env*/.workbuddy/tests-e2e`，但**必须包含 `db/`（SQL 迁移）与 `scripts/`**；上传后用 `find . -name '._*' -delete` 清理扩展属性文件。
- 备份：`npm run backup`（`scripts/backup-db.mjs`，使用 `VACUUM INTO` 生成 `data/backups/bridge-YYYYMMDDHHMMSS.db`）；改动数据库前在对应环境先执行备份并记录数据量。**不要用代码生成二进制备份文件提交仓库**；SQL 结构变更只以 `db/migrations/*.sql` 形式入库。
- 写数据库变更：必须追加 `db/migrations/v<major>_<seq>_<name>.sql`，**禁止修改已发布的迁移文件**，禁止在 TS 代码里写 `CREATE TABLE`/`ALTER TABLE`/一次性数据回填等 DDL/DML 迁移。`getDb()` 会自动按文件顺序执行未应用迁移并记录到 `schema_migrations`；迁移失败会整体回滚事务并阻止启动。部署前在本地与 stg 验证新库 + 旧库副本升级两条路径，并检查数据量不变。
- 环境变量（在服务器 `.env` / 本地 `.env.local`）：`ADMIN_PASSWORD`、`ADMIN_USERNAME`、`COOKIE_SECURE`、`DATABASE_PATH`、`SEED_DIR`、AI/视觉模型 Key 等；不提交、不在日志/文档写明文。

## 账号与权限约定

- 内置站点管理员账号：用户名 `ADMIN_USERNAME`（默认 `admin`），密码沿用 `ADMIN_PASSWORD`（本地默认 `bridge-admin`）；首次启动自动创建（role=admin, status=active）。`/admin` 管理员密码应急登录校验通过后签发内置管理员账号的真实会话（`hayato_session`）；旧 `bd_admin` Cookie 不再作为凭据，仅清理历史残留。禁止恢复“无用户身份的幽灵管理员”路径。
- 用户状态：`pending`（待审核，注册默认）/ `active`（正常）/ `disabled`（禁用）。`pending` 可登录与只读浏览，但所有写接口（上传、修改资料/密码、改个人牌集）必须返回 403 并提示待审核；管理员在「管理后台 → 用户管理」审核通过（`approve`）后变为 `active`，同时自动为其各允许上传空间创建个人牌集。禁用用户/重置密码立即使其所有会话失效。
- 个人牌集：每个用户在每个空间最多一个，`owner_user_id` + `is_personal=1`，slug 规则 `u-{userId}-{spaceId}`，默认标题 `{displayName}的牌集`，分类「个人牌集」，所在空间为主空间（或管理员加入的空间），审核通过时创建；默认公开，本人可在 `/me` 改名/切换私密。
- 权限与可见性统一放 `src/lib/server/access.ts`：匿名仅公开空间下的公开牌集；空间成员可读私密空间与空间内非公开普通牌集；私密个人牌集仅本人 + 站点管理员；站点管理员全量。页面/API/导出（`/api/export`）都必须走同一套 viewer 校验，禁止只在前端隐藏。
- 上传（`/api/admin/publish`）：空间 `allow_member_upload=1` 是所有上传的总开关，关闭时空间内任何牌集都不可上传（站点管理员也不例外），前端不得列出、接口必须拒绝；开启后普通用户仅能上传到自己的个人牌集且要求仍是该空间成员；空间 owner/editor 可上传到空间内有编辑权限、同时公开且 `allow_upload=1` 的非个人牌集；站点管理员可上传允许上传空间内公开且 `allow_upload=1` 的非个人牌集或自己的个人牌集。非个人牌集关闭 `allow_upload` 时接口同样拒绝。上传按用户+IP 限流。
- 空间管理开关：`is_public`、`allow_register`、`allow_member_upload` 在后台「空间管理」维护，且空间卡片展示关联牌集（公开/私密、个人牌集所有者、上传开关是否生效）；首期仅合工之家空间 `allow_register=1`。导航「管理后台」仅管理员登录后显示。管理员可在「用户管理」直接更改任一用户的主空间；选择未加入的空间会自动加入为只读成员并设为主空间（唯一主空间）。

## 测试与质量

- **TDD（硬约束）**：所有功能/修复/重构先写失败测试再写实现（red → green → refactor）；修 bug 先补能复现的失败用例。禁止“先写实现、事后补几个测试”。
- **测试必须对应需求**：每个测试文件/用例标注需求编号（D-001 的 `D1–D41` 或 feature 验收项）；需求→测试映射维护在 `docs/designs/D-001-practice-ground/09-test-traceability.md`；新增/变更需求必须同步补正例、反例/边界与相关 E2E/黄金样例，没有测试的需求不算完成。
- 提交前必须运行：`npm run typecheck`、`npm test`；涉及 UI/交互/接口加跑本地 E2E：`npm run e2e`（本地 dev 运行中；`E2E_LIVE_AI=1` 才跑真实 AI）。
- 后端逻辑改动在 `tests/` 补 Vitest 单测（用独立临时 `DATABASE_PATH` + `resetDbCache()`；注册/审核/权限/迁移至少覆盖正反路径）；浏览器关键流程在 `tests-e2e/` 补 E2E（验证码从 SVG 文本解析算式；注册流程需 `E2E_ALLOW_REGISTER=1` 才创建真实账号；stg 使用独立数据库可跑完整含注册审核的 E2E）。
- 冒烟：`SMOKE_BASE_URL=<url> SMOKE_NO_PROXY=1 npm run smoke`；stg/prod 发布后必须跑。
- E2E 注意：不要用 `waitUntil: 'networkidle'`（dev 长连接），用 `load` + 固定等待；默认注入 `hayato:changelog-seen=<CURRENT_VERSION>` 避免更新日志弹窗干扰；浏览器路径可用 `PLAYWRIGHT_CHROME` 覆盖；管理密码从 `E2E_ADMIN_PASSWORD` 或 `.env.local` 读取，测试脚本不得打印密码/Token。
- 移动端/微信兼容注意：牌桌字号测量必须使用独立探针，禁止把 `getComputedStyle` 放大后的字号再写回 CSS 变量形成反馈循环。

## 文档与版本

- 中大型需求在 `docs/designs/D-xxx-slug/` 建需求包（`README` + `01-requirements` + `02-architecture` + `03-detailed/` + `04-testing` + `05-release`），小需求用单文件 `docs/designs/D-xxx-slug.md`；详见 `docs/README.md`「维护流程」。
- 每个功能/修复先在需求包对应文档（或 `docs/features/F-xxx-*.md`）建或更新；feature 文档头含 id、title、status、introduced、last_updated、code、tests、related_decisions，正文含背景、范围、设计、验收、迭代记录；发布后把状态改为 `released` 并更新 `introduced` 版本、`code`/`tests` 路径。
- 发版：新增 `docs/releases/vX.md`；涉及架构/流程取舍写 `docs/adr/ADR-xxxx-*.md`；线上事故写 `docs/postmortems/YYYY-MM-DD-*.md`；同步更新 `docs/README.md` 索引与 `README.md` 必要说明；更新 `src/lib/changelog.ts`（`CURRENT_VERSION` + 新增 `CHANGELOG` 条目，保留历史版本）。
- 文档与代码同提交；不要只在对话/临时文件里记录约定。
