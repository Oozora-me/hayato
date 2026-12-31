# Hayato 系统架构与技术方案（as-is）

> 最后更新：2026-12-31（v1.3，补齐现状技术方案）
>
> 文档定位：本文是**已上线系统**的技术方案与架构基线（as-is）。尚未实现的需求方案放 `designs/D-xxx`，功能验收口径放 `features/F-xxx`，跨项目取舍放 `adr/`，发布记录放 `releases/`。代码、数据结构、接口或部署方式变更时同步更新本文。

## 1. 系统定位与边界

Hayato 是桥牌牌谱复盘与教学 Web 工作台：PBN 解析/编辑、浏览器内双明手分析、逐张演示与投屏、赛事牌集存档、本地牌库与截图识别导入、AI 点评、用户与空间权限。

- **浏览器负责重计算**：双明手 DDS（WASM Web Worker）、本地牌库（IndexedDB）、双明手结果缓存（localStorage）、截图识别交互、牌局推演与编辑器。
- **服务端负责内容与轻量管理**：Next.js App Router SSR/API、SQLite 数据、牌谱导入导出、访问统计、AI/识图代理与额度、账号会话与权限校验。
- **单机部署**：阿里云 ECS + Nginx + systemd，Node.js 22，单进程（单实例）；目标配置 2 vCPU / 1.8GB 内存 / 40GB 磁盘。

## 2. 总体架构

```mermaid
flowchart TB
  subgraph Client["浏览器"]
    UI["React 19 页面 / 组件<br/>工作台 · 投屏 · 编辑器 · 本地牌库 · 管理后台"]
    CORE["lib/core 纯函数领域层<br/>pbn · auction · board · scoring · cards · play-line ..."]
    WORKER["dd.worker.ts<br/>bridge-dds WASM（串行队列）"]
    IDB[("IndexedDB<br/>hayato-local")]
    LS[("localStorage<br/>DD 缓存 / 更新日志已读")]
    UI --> CORE
    UI --> WORKER
    UI --> IDB
    WORKER --> LS
  end

  subgraph Server["Next.js 服务端（单进程 Node 22）"]
    SSR["App Router 页面（force-dynamic SSR）"]
    API["/api/* Route Handlers"]
    SVC["lib/server 业务与数据访问<br/>auth · access · queries · boards · tags · ai · vision ..."]
    AUTH["会话 Cookie hayato_session"]
    MEM[("进程内存<br/>验证码 Map · 限流桶")]
    SSR --> SVC
    API --> SVC
    SVC --> AUTH
    SVC --> MEM
  end

  subgraph Data["持久化与外部依赖"]
    DB[("SQLite data/bridge.db<br/>WAL · FK · busy_timeout 5s")]
    FS[("本地文件<br/>data/uploads · data/backups")]
    LLM["外部模型 API<br/>智谱 / DeepSeek"]
  end

  UI -->|"fetch / SSR 导航"| SSR
  UI -->|"fetch JSON"| API
  SVC --> DB
  SVC --> FS
  SVC --> LLM
```

请求路径：动态页面 `force-dynamic`，服务端先 `getDb()`（含迁移与内置管理员补建）→ 按 `getViewer()` 校验可见性 → 查库渲染；API 路由按 zod 校验入参 → 业务层 → JSON 响应。页面与 API 复用同一套 `lib/core` / `lib/server` 函数，保证客户端推演与服务端导出一致。

## 3. 技术栈与工程约束

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | Next.js 16 App Router + React 19 | TypeScript；动态页面 `force-dynamic`；`staleTimes.dynamic=30` 客户端路由缓存 |
| 样式 | Tailwind CSS v4 + CSS 变量 | 纸感浅色 / 墨绿深色双主题；移动端与微信字号适配 |
| 数据库 | SQLite（`node:sqlite` DatabaseSync） | WAL、`foreign_keys=ON`、`busy_timeout=5000`；迁移由 `db/migrations/*.sql` 唯一管理 |
| 领域计算 | 自研 `lib/core` + `bridge-dds` WASM | 双明手在 Web Worker 中运行，不占服务端 CPU |
| 校验 / UI | zod 4、lucide-react、sharp | 接口入参校验；图片处理（打赏头像） |
| 测试 | Vitest、playwright-core + node:test、smoke 脚本 | 21 个单测文件；5 个 E2E 文件；`scripts/smoke.mjs` |
| 构建注意 | Turbopack resolveAlias | `bridge-dds` 的 `import("module")` 分支在浏览器构建时指向 `lib/client/browser-module-stub.ts` |

## 4. 目录与分层

```
src/
  app/(site)/...          页面：首页、空间、赛事、轮次、牌局工作台、本地牌库、标签、个人中心、注册登录、管理后台
  app/api/...             Route Handlers（认证、内容、导出、AI/识图、统计、反馈、支持、管理后台）
  app/globals.css         设计变量与主题
  components/board/       牌桌、工作台、投屏、编辑器、双明手/叫牌/打牌面板、手牌遮挡
  components/admin/       后台控制台及各管理面板（空间、用户、牌集、导入、统计、AI、服务器、打赏墙、标签）
  components/auth/        登录注册表单、个人中心面板
  components/library/     本地牌库、本地牌集、截图识别
  components/             站点框架 SiteChrome、Select、Switch、Tooltip、更新日志、反馈、支持、追踪
  lib/core/               纯函数领域层：pbn / serialize / cards / auction / board / scoring / types /
                          play-line / play-record / assumed-contract / analysis-mode / candidates /
                          next-cards / dd / tags / meta
  lib/client/             浏览器适配：dd-client（Worker 通信）、dd-cache（localStorage）、
                          local-store（IndexedDB）、use-* Hooks
  lib/server/             唯一数据访问与业务层：db、migrations、queries、importer、boards、export、
                          auth、access、users、passwords、captcha、rate-limit、api、tags、tag-search、
                          analytics、ai、ai-policy、vision、vision-config、supporters、system-status
  workers/dd.worker.ts    DDS WASM 求解 Worker（串行队列、超时控制）
db/migrations/            版本化 SQL 迁移（唯一 Schema 来源）
scripts/                  备份、冒烟、种子、录制引导视频
tests/                    Vitest 单元测试
tests-e2e/                Playwright 浏览器 E2E
docs/                     文档体系（architecture / designs / features / adr / releases / operations / postmortems）
```

分层约束：`lib/core` 不依赖 DOM/Node/DB；`lib/client` 只放浏览器能力；`lib/server` 是唯一数据访问层；组件不直接拼接 SQL。

## 5. 数据模型

SQLite 文件默认 `data/bridge.db`（`DATABASE_PATH` 可覆盖）。所有数据库变更只通过 `db/migrations/v<major>_<seq>_<name>.sql` 增量迁移（`migrations.ts` 按文件名顺序执行并记入 `schema_migrations`）；禁止修改已发布迁移，禁止在 TS 代码里写 DDL/一次性数据回填。升级前必须 `npm run backup`（`VACUUM INTO`）。当前迁移至 `v1_05_supporters_wording.sql`。

```text
spaces (id, slug UNIQUE, title, subtitle, description, is_public,
        allow_register, allow_member_upload, sort_order, ...)
  └─ collections (id, space_id, owner_user_id, is_personal, slug UNIQUE, title,
                  subtitle, description, kind, category, location, start_date,
                  end_date, source_url, accent, is_public, allow_upload, sort_order, ...)
       ├─ stages (id, collection_id, title, description, sort_order)
       │    └─ rounds (id, stage_id, collection_id, title, subtitle, sort_order, source_file)
       └─ boards (id, collection_id, round_id, board_no, room, table_no,
                  contract, declarer, result, ns_score, scoring, dealer,
                  vulnerable, ns_names, ew_names, has_play, pbn, tags_json, ...)

users (id, username UNIQUE COLLATE NOCASE, phone UNIQUE NULL, display_name,
       password_hash, role('user'|'admin'), status('pending'|'active'|'disabled'),
       tier('normal'|'vip'), is_founder, created_at, last_login_at)
sessions (token_hash PK, user_id, expires_at, created_at, last_seen_at, ip, user_agent)
space_members (space_id, user_id, role('owner'|'editor'|'viewer'), is_primary, created_at, PK(space_id,user_id))
supporters (id, display_name, avatar_url, message, badge, amount_label, is_visible, sort_order, ...)
ai_usage (day, scope('user'|'guest'|'global'), scope_key, feature('chat'|'vision'), provider, count, updated_at,
          PK(day,scope,scope_key,feature,provider))
tags (id, slug UNIQUE, name, category, description, sort_order)
board_tags (board_id, tag_id, source('manual'|'ai'), created_by, created_at, PK(board_id,tag_id))

settings (key PK, value)                # 目前有 ai_policy
feedback (id, message, contact, page, created_at)
page_views (id, path, referrer, visitor, user_id, created_at)
schema_migrations (version PK, applied_at)
```

关键业务约定：

- `settings` 的 `ai_policy` 存每日额度与普通用户 DeepSeek 开关；读取时与代码默认值合并（缺字段走默认）。
- `spaces` 三个内置公开空间（专业赛事、Oozora、合工之家）；`allow_register` / `allow_member_upload` 默认仅合工之家=1；迁移只做增量，不覆盖后台后续修改。
- 个人牌集：`owner_user_id` + `is_personal=1` 每人每空间最多一个（部分唯一索引），`slug=u-{userId}-{spaceId}`，标题 `{displayName}的牌集`，审核通过时自动创建；`kind` 区分赛事 / 教学 / 个人牌集。
- 同轮次同牌号可有多张牌桌（开室/闭室）变体，由 `table_no` 区分。
- `pbn` 保存原始 PBN 文本，其他摘要字段为解析/导入时生成；编辑器的本地演示改动不写库，可通过导出 PBN 保存。

## 6. 认证、权限与安全

### 6.1 认证与会话

- 注册：用户名 + 手机号 + 密码 + SVG 算式验证码；密码 `scrypt` 加盐哈希；注册默认 `status=pending`（可登录只读）；管理员后台审核通过 → `active` 并自动创建个人牌集。
- 会话：`sessions` 只存 token 的 SHA-256，有效期 30 天；Cookie `hayato_session`（httpOnly、SameSite=Lax，`COOKIE_SECURE=1` 时 Secure）；禁用 / 重置密码立即删会话；修改密码保留当前会话、踢掉其他会话。
- 验证码：进程内存 Map，答案只存哈希，5 分钟 TTL，一次性校验即失效；多实例部署需改共享存储。
- 站点管理员：`users.role=admin`；首个内置管理员不可禁用/降级，至少保留一个可用管理员；`/admin` 应急入口校验 `ADMIN_PASSWORD` 后签发内置管理员账号的真实会话（旧 `bd_admin` Cookie 只清理）；`requireAdminApi()` 只认真实管理员会话。

### 6.2 权限矩阵

统一由 `src/lib/server/access.ts`（`getViewer()` 解析会话）校验，页面 / API / 导出共用；**服务端校验，不依赖前端隐藏**。

| 操作 | 匿名 | pending | active 用户 | 空间 owner/editor | 站点管理员 |
| --- | --- | --- | --- | --- | --- |
| 浏览公开空间 / 公开牌集 / 导出公开内容 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 浏览私密空间或空间内非公开普通牌集 | ❌ | 仅空间成员 | 仅空间成员 | ✅ | ✅ |
| 浏览私密个人牌集 | ❌ | 仅本人 | 仅本人 | — | ✅ |
| 上传牌谱到个人牌集 | ❌ | ❌(403) | ✅（需空间 `allow_member_upload=1`） | ✅ | ✅ |
| 上传到非个人牌集 | ❌ | ❌ | ❌ | ✅（需 `is_public=1` 且 `allow_upload=1`，且空间允许上传） | ✅（同条件） |
| 编辑牌局标签 | ❌ | ❌(401/403) | ✅ 仅自己个人牌集 | ✅ 有编辑权限牌集 | ✅ |
| 改个人资料 / 改密码 / 改个人牌集 | ❌ | ❌(403) | ✅ 仅本人 | — | ✅（牌集） |
| 后台管理（空间/用户/牌集/导入/标签/打赏/系统/AI 配置） | ❌ | ❌ | ❌ | ❌ | ✅ |

补充：空间 `allow_member_upload=1` 是上传总开关，关闭时空间内任何牌集都不可上传（管理员也不例外）；普通用户上传仅能进自己的个人牌集且仍需是该空间成员。

### 6.3 安全与限流

- 输入校验：API 入参统一 zod；错误信息经 `apiError()` 返回中文可读提示。
- 限流（`lib/server/rate-limit.ts`，进程内存固定窗口，单实例足够；多实例需换 Redis）：验证码 120 次/10 分钟/IP、注册 20 次/小时/IP、登录 80 次/10 分钟/IP、上传 30 次/10 分钟/(用户+IP)、反馈 6 次/10 分钟/IP、访问埋点 120 次/分钟/IP、AI 对话 30 次/10 分钟/IP、视觉识别 60 次/10 分钟/IP、改密码 10 次/30 分钟/用户+IP。
- 密钥：AI Key 仅从环境变量读取，不落库、不下发客户端；后台「AI 与额度」只展示脱敏状态。
- 匿名统计：访问埋点按 IP+UA+日期哈希生成每日 visitor，不保存原始 IP/UA；登录用户按服务端会话写 `user_id`。
- 上传：管理后台导入/发布写 `boards`，本地牌库上传走 `/api/admin/publish` 同一套 viewer 校验；`data/uploads/` 为运行时静态目录（gitignore）。

## 7. 核心技术机制

- **PBN 与牌局模型**：`lib/core/pbn.ts` 自研解析（标签、Auction/Play、`=n=`、`[Note]`、NAG、违规标记、注释），缺省 Dealer/Vulnerable 按 16 副循环推导；`board.ts` / `scoring.ts` / `auction.ts` 计算叫牌合法性、定约、计分与 IMP。
- **双明手（DDS）**：`lib/client/dd-client.ts` 懒创建 Worker，消息带递增 id + 超时，Worker 内串行队列；结果按牌局键缓存 `localStorage`（`hayato.dd.cache.v2`，上限 4000 条，按快照版本通知订阅者）。服务端不做 DDS 计算。
- **本地牌库**：IndexedDB `hayato-local`（store `collections`），存本地牌集与牌局、标签（`LocalBoard.tags`），完全离线可用；登录后可选空间/牌集上传云端。
- **AI 与额度**：`ai-policy.ts` 管理模型目录（`AI_MODELS`：GLM 免费文本/视觉 + DeepSeek `deepseek-flash`）、等级权限与每日额度；`ai_usage` 按北京时间自然日计数（游客按 IP 哈希、登录按 userId、全站 DeepSeek 兜底）；调用前事务预占、失败归还、跨模型自动回退转移计数；`ai.ts` 负责上游调用与备用模型切换（402/鉴权/限流/网络错误时提示并切换）。
- **访问统计**：前端 `AnalyticsTracker` 自动 `POST /api/analytics/view`（排除 `/admin`、`/api`），后台聚合今日/区间、登录用户活跃度与常访问页面。
- **牌例标签**：`tags` 目录由 `lib/server/tags.ts` 维护，`board_tags.source` 预留 `ai`；`setBoardTags()` 只覆盖同 source 记录；后台可增删改排序，已被使用的标签禁删。
- **备份**：`scripts/backup-db.mjs` 使用 `VACUUM INTO` 生成 `data/backups/bridge-YYYYMMDDHHMMSS.db`（600 权限）；prod 由 crontab 每日 04:20 执行。
- **服务器状态**：`system-status.ts` 读取 CPU 短采样/内存/磁盘/负载/进程内存/SQLite 与备份大小（macOS 内存按可回收页口径）。

## 8. 接口清单（/api）

| 分组 | 路径（方法） | 鉴权 | 说明 |
| --- | --- | --- | --- |
| 认证 | `auth/captcha`(GET)、`auth/register`(POST)、`auth/login`(POST)、`auth/logout`(POST)、`auth/me`(GET) | 公开 / 会话 | 验证码、注册、登录、登出、当前用户 |
| 个人中心 | `me`(PATCH)、`me/collections/[id]`(PATCH) | 登录 + active | 改显示名/密码；改个人牌集标题与公开性 |
| 内容与导出 | `export`(GET, `?board=|round=|collection=`) | `getViewer()` 可见性 | 输出标准 PBN |
| 标签 | `tags`(GET)、`boards/[id]/tags`(GET/PUT) | 公开读；写需编辑权限 | 标签目录查询、牌局标签读写 |
| AI / 视觉 | `ai/chat`(GET/POST)、`vision/parse`(GET/POST) | 公开 + 等级额度 + IP 限流 | 对话点评 / 截图识别（Key 仅服务端） |
| 统计与反馈 | `analytics/view`(POST)、`feedback`(POST/GET/DELETE) | 公开埋点 / 管理查删 | 访问上报、反馈提交 |
| 支持 | `supporters`(GET)、`supporters/avatar/[name]`(GET) | 公开 | 打赏墙、头像静态读取 |
| 后台-登录 | `admin/login`(POST)、`admin/logout`(POST) | 公开 / 管理员 | 管理员应急登录 |
| 后台-内容 | `admin/boards`(GET/PUT/DELETE)、`admin/collections`(POST/PATCH/DELETE)、`admin/import`(POST)、`admin/publish`(POST)、`admin/rounds/[id]`(DELETE)、`admin/stages/[id]`(DELETE) | 管理员 / 发布按 viewer | 牌局/牌集/阶段/轮次维护，PBN 导入，牌谱上传发布 |
| 后台-空间用户 | `admin/spaces`(GET/POST)、`admin/spaces/[id]`(PATCH/DELETE)、`admin/spaces/[id]/members`(POST/DELETE)、`admin/users`(GET)、`admin/users/[id]`(PATCH/DELETE) | 管理员 | 空间开关/成员、用户审核/禁用/重置/等级 |
| 后台-其他 | `admin/tags`(GET/POST/PATCH/DELETE)、`admin/supporters`(GET/POST/PATCH/DELETE)、`admin/supporters/upload`(POST)、`admin/ai`(GET/PUT)、`admin/analytics`(GET)、`admin/system`(GET) | 管理员 | 标签、打赏墙、AI 额度策略、统计、服务器状态 |

## 9. 页面路由（/）

| 路径 | 说明 |
| --- | --- |
| `/` | 首页（介绍、入口、支持区与打赏墙） |
| `/spaces`、`/spaces/[slug]` | 空间列表、空间内牌集 |
| `/events`、`/events/[slug]` | 赛事存档列表与详情（阶段 → 轮次 → 牌桌） |
| `/rounds/[id]` | 轮次牌局列表 |
| `/boards/[id]` | 牌局工作台（牌桌、双明手、叫牌、打牌、概览、投屏、AI 助教） |
| `/library`、`/local/[collectionId]` | 本地牌库与本地牌集浏览 |
| `/tags` | 按标签检索牌例 |
| `/login`、`/register`、`/me` | 登录、注册、个人中心 |
| `/admin` | 管理后台（管理员） |

## 10. 非功能设计

- **性能与容量**：单进程 + SQLite 适合当前教学/个人规模（v1.3 线上约 23 牌集 / 9687 牌局 / 116 轮次量级）；重计算全部在浏览器；页面 `force-dynamic` + 30 秒客户端路由缓存。若增长到多实例需迁移数据层并替换内存限流/验证码。
- **可靠性与恢复**：迁移失败整体回滚并阻止启动；发布前备份（stg/prod 各自独立库）；`VACUUM INTO` 一致性快照；部署后有 smoke + E2E 验证；线上问题写 postmortem。
- **可观测性**：管理后台「访问统计」与「服务器状态」；smoke 脚本覆盖关键页面 200 与静态资源。
- **兼容性**：桌面 / 移动端自适应；禁用文本自动缩放，微信最小字号放大时切换自适应高度布局；GlobalTooltip 仅鼠标指针生效。

## 11. 测试与验证策略

| 层 | 位置 | 覆盖 |
| --- | --- | --- |
| 单元测试 | `tests/*.test.ts`（21 个文件） | PBN/序列化、叫牌与计分、cards、board、双明手映射、play-line、候选牌、AI 策略/额度、认证、权限（spaces）、标签、迁移、统计、支持等 |
| 浏览器 E2E | `tests-e2e/{site,auth,workbench,tags,admin}.test.mjs` | 首页/空间/牌局工作台/本地库、注册审核、标签、管理后台；`E2E_LIVE_AI=1` 才跑真实 AI；`E2E_ALLOW_REGISTER=1` 才创建真实账号 |
| 冒烟 | `scripts/smoke.mjs` | 首页、赛事、轮次、工作台、本地牌库、管理后台、私密牌集、静态资源、埋点接口 |
| 手工/发布 | `docs/operations/deployment.md` | stg 完整 E2E → prod 关键 E2E；线上截图核对 |

提交前必跑 `npm run typecheck`、`npm test`；涉及 UI/交互/接口加跑 `npm run e2e`（需本地 dev 运行）。后端逻辑改动补 Vitest 单测（独立临时 `DATABASE_PATH` + `resetDbCache()`），浏览器关键流程补 E2E。

## 12. 部署与运行

- 环境：本地 `127.0.0.1:3100`（`tmp/dev-start.sh`）；stg `https://hayato-stg.oozora.top`（`/www/wwwroot/hayato-stg`，systemd `hayato-stg`，端口 3101，独立 DB）；prod `https://hayato.oozora.top`（`/www/wwwroot/hayato`，systemd `hayato`，端口 3100）。
- 流程：功能分支开发 → 本地 typecheck/test/E2E → 部署 stg → stg smoke + 完整 E2E → 合并 `main` → 备份 prod → 部署 prod → prod smoke + 关键 E2E。详见 `operations/deployment.md` 与根目录 `AGENTS.md`。
- 运行时环境变量：`ADMIN_PASSWORD`、`ADMIN_USERNAME`、`COOKIE_SECURE`、`DATABASE_PATH`、`SEED_DIR`、`ZHIPU_*`、`DEEPSEEK_*_NORMAL|VIP`（AI Key 不提交仓库）。
- 上传部署排除 `node_modules/.next/data/tmp/.git/.env*/.workbuddy/tests-e2e`，必须包含 `db/` 与 `scripts/`；上传后清理 `._*` 扩展属性文件并 `chown -R www:www`。

## 13. 已知风险、技术债与演进方向

- 部署重建会删除旧 `_next/static/chunks`，微信缓存旧 HTML 时会请求旧 chunk 404；可保留上一版静态 chunks 降低影响。
- 备份为整库 `VACUUM INTO` 本地文件；已加每日 cron，仍未做异地/对象存储与恢复演练。
- 内存状态（限流桶、验证码、DB 连接缓存）决定了当前只能单实例部署；多实例需先外置。
- 账号体系可补：会话定期清理、短信/邮箱找回密码、管理员对个人牌集/上传内容的后台治理入口。
- 文档无自动化校验，依赖提交规范与发布流程人工核对；可后续在提交检查中加入文档存在性校验。
- 叫牌练习场等新功能的设计见需求包 `designs/D-001-practice-ground/`，落地后回填到本文与 feature 文档。
