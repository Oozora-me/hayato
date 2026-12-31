# Hayato 系统架构说明

> 最后更新：2026-12-27（v1.2：用户等级、AI 额度与牌例标签）

## 1. 系统定位与边界

Hayato 是桥牌牌谱复盘与教学 Web 工作台：PBN 解析/编辑、浏览器内双明手分析、逐张演示与投屏、赛事牌集存档、本地牌库与截图识别导入、AI 点评。

- **浏览器负责重计算**：双明手 DDS（WASM Worker）、本地牌库（IndexedDB）、双明手结果缓存（localStorage）、截图识别的前端交互。
- **服务端负责内容与轻量管理**：Next.js App Router SSR/API、SQLite 数据、牌谱导入导出、访问统计、AI/识图代理、管理员会话。
- **单机部署**：阿里云 ECS + Nginx + systemd，Node.js 22，单进程；当前 2 vCPU / 1.8GB 内存 / 40GB 磁盘。

## 2. 技术栈

- Next.js 16（App Router，`force-dynamic` 动态页面）、React 19
- TypeScript、Tailwind CSS v4 + 自定义设计变量（`src/app/globals.css`）
- SQLite（Node 内置 `node:sqlite`，WAL 模式）
- `bridge-dds`（DDS WASM，在 Web Worker 中运行）
- `zod` 校验、`lucide-react` 图标、`sharp` 图片处理（如需）
- 测试：Vitest 单测；Playwright（`playwright-core`）+ `node:test` E2E

## 3. 目录与分层

```
src/
  app/(site)/...          页面：首页、空间、赛事、轮次、牌局、本地牌库、管理后台
  app/api/...             admin 管理接口、export、analytics、feedback、ai/vision
  components/board/       牌桌、工作台、投屏、编辑器、双明手/叫牌/打牌面板
  components/admin/       登录、控制台、牌局/导入/反馈/统计/用户/空间/服务器状态管理
  components/auth/        登录注册表单、个人中心面板
  components/library/     本地牌库、本地牌集、截图识别
  components/             站点框架、通用 Select / Tooltip、更新日志、反馈、支持
  lib/core/               纯函数领域层：pbn/serialize/cards/auction/board/scoring/
                          play-line/assumed-contract/analysis-mode/dd/...
  lib/client/             Worker 客户端、IndexedDB 本地库、DD 缓存、候选结果 Hook
  lib/server/             db、migrations、queries、importer、boards、auth、access、
                          users、supporters、tags、passwords、captcha、api、analytics、
                          ai、ai-policy、vision、rate-limit、system-status
db/migrations/            版本化 SQL 迁移（唯一 Schema 来源）
  workers/dd.worker.ts    DDS WASM 求解 Worker（串行队列）
scripts/                  备份、冒烟、种子/抓取、引导视频录制
tests/                    单元测试
tests-e2e/                浏览器 E2E 回归
docs/                     本体系（功能、架构、版本、ADR、运维、复盘）
```

分层原则：`lib/core` 不依赖 DOM/Node/DB；`lib/server` 是唯一数据访问层；页面与 API 复用同一套领域函数，保证客户端推演与服务端导出一致。

## 4. 数据模型

SQLite 文件默认 `data/bridge.db`（`DATABASE_PATH` 可覆盖）。所有数据库变更只通过 `db/migrations/v<major>_<seq>_<name>.sql` 增量迁移（`src/lib/server/migrations.ts` 按文件名顺序执行并记录在 `schema_migrations`）；禁止修改已发布迁移文件，禁止在 TS 代码里写 DDL/一次性数据迁移。升级前必须 `npm run backup`（`VACUUM INTO`）。

```text
spaces (id, slug UNIQUE, title, subtitle, description, is_public,
        allow_register, allow_member_upload, sort_order, ...)
  └─ collections (id, space_id, owner_user_id, is_personal, slug UNIQUE, title,
                  subtitle, description, kind, category, location, start_date,
                  end_date, source_url, accent, is_public, allow_upload, sort_order, ...)
       └─ stages (id, collection_id, title, description, sort_order)
            └─ rounds (id, stage_id, collection_id, title, subtitle, sort_order, source_file)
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

settings (key PK, value)                # ai_policy 存每日额度与普通用户 DeepSeek 开关
feedback (id, message, contact, page, created_at)
page_views (id, path, referrer, visitor, user_id, created_at)
schema_migrations (version PK, applied_at)
```

关键业务约定：

- `spaces` 内置三个默认公开空间：专业赛事空间、Oozora空间、合工之家空间（合肥工人文化宫）；`allow_register` 与 `allow_member_upload` 默认仅合工之家=1（专业赛事空间、Oozora空间不开放注册且不允许成员上传）。迁移只做增量，不覆盖后台后续修改。
- 牌集：`owner_user_id` + `is_personal=1` 为个人牌集，每人每空间最多一个（部分唯一索引），`slug = u-{userId}-{spaceId}`，标题 `{displayName}的牌集`，审核通过时自动创建；普通牌集可属于空间，`kind` 区分赛事 / 教学 / 个人牌集。
- 同一轮次同一牌号可有多张牌桌（开室/闭室）的多个牌局变体，由 `table_no` 区分。
- `pbn` 保存原始 PBN 文本，其他摘要字段为解析/导入时生成；编辑器的本地演示改动不写库，可通过导出 PBN 保存。
- 内置管理员账号 `ADMIN_USERNAME`（默认 admin）+ `ADMIN_PASSWORD` 在启动时幂等补建（`role=admin`）。

## 5. 认证与权限

- **账号体系**：用户名 + 手机号 + 密码（scrypt 哈希）+ SVG 算式图形验证码；注册默认 `status=pending`（待审核，只读浏览），管理员在后台「用户管理」审核通过后变为 `active` 并自动创建个人牌集；禁用/重置密码立即失效所有会话。会话存 `sessions`（只存 token SHA-256，30 天），Cookie `hayato_session`（httpOnly、SameSite=Lax，HTTPS 下 Secure）。首期不做短信验证与自助找回。
- **站点管理员**：`users.role=admin` 登录后可见「站点管理」后台；首个内置管理员（最小 id，默认 `admin`）不可禁用或降级，其他管理员可禁用/降级但至少保留一个可用管理员；`/admin` 管理员密码应急入口校验 `ADMIN_PASSWORD` 后签发内置管理员账号的真实 `hayato_session` 会话；旧 `bd_admin` Cookie 仅清理、不再作为登录凭据；`requireAdminApi()` 只认真实管理员账号会话。
- **空间角色**：`space_members.role` 为 `owner / editor / viewer`；空间开关 `is_public / allow_register / allow_member_upload` 在后台「空间管理」维护；空间管理同时展示每个空间的关联牌集（公开/私密、个人牌集所有者、上传开关是否生效）。
- **可见性**（`src/lib/server/access.ts`，页面/API/导出共用 `getViewer()`）：匿名仅公开空间下的公开牌集；空间成员可读私密空间与空间内非公开普通牌集；私密个人牌集仅本人 + 站点管理员；管理员全量。
- **写权限**：`pending` 用户所有写接口返回 403；空间 `allow_member_upload=1` 是空间上传总开关，关闭时空间内任何牌集都不可上传（站点管理员也不例外）。开启后普通用户只能上传到自己的个人牌集（仍需空间成员）；空间 owner/editor 可上传到空间内有编辑权限、同时 `is_public=1` 且 `allow_upload=1` 的非个人牌集；站点管理员可上传允许上传空间内公开且 `allow_upload=1` 的非个人牌集或自己的个人牌集；管理后台内容维护目前仍由站点管理员执行（owner/editor 后台内容界面后续开放）。

## 6. 核心流程

- **页面请求**：动态页面 `force-dynamic`，服务端在 `ensureSeeded()` 后查库并渲染；管理员态决定是否可见私密内容。
- **PBN 导入**：`parsePbn` 解析多副牌 → 自动建阶段/轮次/牌局（或导入到指定牌集）→ 写库；支持粘贴/文件。
- **牌桌分析**：客户端解析 PBN → `BridgeTable` 展示四家牌 → 双明手 Hook 调用 Worker 求解 → 候选牌 ±墩徽标 / 4×5 表；结果按牌局缓存 localStorage。
- **编辑器**：仅编辑「牌型」「叫牌」，清除与原有打牌/标签冲突的字段；首攻按叫牌与庄家推导。
- **导出**：`/api/export?board=|round=|collection=` 输出标准 PBN。
- **访问统计**：前端自动 `POST /api/analytics/view`，按 IP+UA+日期哈希生成匿名每日 visitor，不存原始 IP/UA；登录用户由服务端会话解析写入 `user_id`（匿名与失效会话为 NULL，用户删除置空）；后台聚合看板并展示登录用户活跃度。
- **AI / 识别**：服务端 `src/lib/server/ai.ts`、`ai-policy.ts`、`vision.ts` 调用外部模型/识图服务；按「场景（chat / vision）× 等级（normal / vip）」选用不同环境变量 Key（`ZHIPU_CHAT_API_KEY` / `ZHIPU_VISION_API_KEY` / `DEEPSEEK_*_NORMAL|VIP_API_KEY`），旧 `ZHIPU_API_KEY` / `DEEPSEEK_API_KEY` 仅兜底；Key 只从环境变量读取，不落库、不下发客户端，后台「AI 与额度」仅展示脱敏状态。模型目录固定于 `AI_MODELS`（GLM 免费文本/视觉列表 + DeepSeek `deepseek-flash`），接口层按等级与后台开关校验模型权限；每日额度按北京时间自然日记入 `ai_usage`（游客按 IP 哈希、登录用户按 userId、全站 DeepSeek 兜底），调用前事务预占、失败归还、自动回退转移计数。默认：游客 3 图/10 句，普通 10/30（DeepSeek 默认关），充值/创始 50/150（DeepSeek 20/60），全站 DeepSeek 100/天（见 F-013）。AI 点评记录由工作台按牌局保存在前端层（切换标签不丢）；首选模型余额不足（402）/鉴权失败/限流/网络不可用时自动切换到当前等级可用且已配置的备用模型并在界面提示。
- **用户等级与打赏**：`users.tier`（normal / vip）与 `users.is_founder` 由管理员在后台设置；充值、创始版与管理员在 AI 权限中按最高等级 `vip` 处理，顶栏与 `/me` 展示徽章。打赏支持爱发电外链与微信收款码（静态图片 `public/support/wechat-qr.jpg`，不收集转账记录）；首页底部弱化展示 `supporters` 打赏墙，后台可增删改/隐藏/上传头像（存 `data/uploads/supporters/`）。
- **牌例标签**：`tags` 与 `board_tags`（`source` 预留 `ai`）；`src/lib/server/tags.ts` 维护目录与保存逻辑。`PUT /api/boards/[id]/tags` 先以 `canEditCollection()` 校验编辑权限（管理员、空间 owner/editor、个人牌集本人），前端概览面板展示与编辑；本地牌库标签存 IndexedDB `LocalBoard.tags`（见 F-015）。

## 7. 部署与运行

- 环境：本地 `127.0.0.1:3100`；stg `https://hayato-stg.oozora.top`（`/www/wwwroot/hayato-stg`，systemd `hayato-stg`，3101，独立 DB）；prod `https://hayato.oozora.top`（`/www/wwwroot/hayato`，systemd `hayato`，3100）。
- 流程：功能分支开发 → 本地测试 → 部署 stg → stg smoke + 完整 E2E（含注册审核上传）→ 合并 main → 备份 prod → 部署 prod → prod smoke + E2E。详见 `operations/deployment.md` 与根目录 `AGENTS.md`。
- 运行约束：单实例 SQLite + 内存限流/验证码；服务端不做 DDS 计算，2C2G 可支撑日常/教学规模访问；后台「服务器状态」可实时查看 CPU/内存/磁盘/负载与进程/数据库大小（CPU 跨平台短采样、macOS 内存按 vm_stat 可回收页口径）。

## 8. 已知风险与演进方向

- 部署重建会删除旧 `_next/static/chunks`，微信缓存旧 HTML 时会请求旧 chunk 404（日志已观察到）；可在部署时保留上一版静态 chunks 降低影响。
- 数据库备份为整库 `VACUUM INTO`，未做异地/定时；后续可加 cron + 对象存储保留。
- 账号体系后续可补：会话定期清理策略、定时备份、管理员对个人牌集/上传内容的后台治理入口、短信/邮箱找回密码。
- 当前没有 `docs` 自动化校验；依靠提交规范与发布流程人工核对（后续可在 CI 增加文档存在性检查）。
