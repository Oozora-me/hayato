# Hayato 系统架构说明

> 最后更新：2026-12-26（v0 基线）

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
  components/admin/       登录、控制台、牌局/导入/反馈/统计管理
  components/library/     本地牌库、本地牌集、截图识别
  components/             站点框架、通用 Select / Tooltip、更新日志、反馈、支持
  lib/core/               纯函数领域层：pbn/serialize/cards/auction/board/scoring/
                          play-line/assumed-contract/analysis-mode/dd/...
  lib/client/             Worker 客户端、IndexedDB 本地库、DD 缓存、候选结果 Hook
  lib/server/             db、queries、importer、boards、auth、api、analytics、
                          ai、vision、rate-limit
  workers/dd.worker.ts    DDS WASM 求解 Worker（串行队列）
scripts/                  备份、冒烟、种子/抓取、引导视频录制
tests/                    单元测试
tests-e2e/                浏览器 E2E 回归
docs/                     本体系（功能、架构、版本、ADR、运维、复盘）
```

分层原则：`lib/core` 不依赖 DOM/Node/DB；`lib/server` 是唯一数据访问层；页面与 API 复用同一套领域函数，保证客户端推演与服务端导出一致。

## 4. 数据模型

SQLite 文件默认 `data/bridge.db`（`DATABASE_PATH` 可覆盖）。所有数据库变更只做增量：`CREATE TABLE IF NOT EXISTS`、`ensureColumn`、幂等回填；升级前必须 `npm run backup`（`VACUUM INTO`）。

```text
spaces (id, slug UNIQUE, title, subtitle, description, is_public, sort_order, ...)
  └─ collections (id, space_id, slug UNIQUE, title, subtitle, description,
                  kind, category, location, start_date, end_date, source_url,
                  accent, is_public, allow_upload, sort_order, ...)
       └─ stages (id, collection_id, title, description, sort_order)
            └─ rounds (id, stage_id, collection_id, title, subtitle, sort_order, source_file)
       └─ boards (id, collection_id, round_id, board_no, room, table_no,
                  contract, declarer, result, ns_score, scoring, dealer,
                  vulnerable, ns_names, ew_names, has_play, pbn, tags_json, ...)

settings (key PK, value)
feedback (id, message, contact, page, created_at)
page_views (id, path, referrer, visitor, created_at)
```

关键业务约定：

- `spaces` 当前内置三个默认公开空间：专业赛事空间、Oozora空间、合工之家空间（合肥工人文化宫）。数据迁移只按 `space_id IS NULL` 回填，不覆盖后台改动。
- 牌集是内容组织单元，可属于某个空间；`kind` 区分赛事 / 教学 / 个人牌集等。
- 同一轮次同一牌号可有多张牌桌（开室/闭室）的多个牌局变体，由 `table_no` 区分。
- `pbn` 保存原始 PBN 文本，其他摘要字段为解析/导入时生成，便于列表查询；编辑器的本地演示改动不写库，可通过导出 PBN 保存。

## 5. 认证与权限（v0 基线 + 规划中用户体系）

- 当前只有**站点管理员**：`/admin` 输入 `ADMIN_PASSWORD`，签发 HMAC 签名 Cookie `bd_admin`（默认 7 天），`isAdmin()` 用于页面与 API `requireAdminApi()`；默认密码 `bridge-admin` 仅用于本地，线上必须通过环境变量修改。
- 公开内容：仅 `is_public` 的空间/牌集对匿名用户可见。私密牌集仅管理员可通过 `includePrivate` 读取。
- 规划中的普通用户体系见 `features/F-011-user-system.md`（已定稿 accepted）：用户名/手机号/密码/图形验证码、主空间（首期仅合工之家空间开放注册）、自动个人牌集与上传、空间成员角色（owner/editor/viewer）；尚未实现。新增表与权限校验必须保持匿名浏览行为不变、保留现有管理员应急入口。

## 6. 核心流程

- **页面请求**：动态页面 `force-dynamic`，服务端在 `ensureSeeded()` 后查库并渲染；管理员态决定是否可见私密内容。
- **PBN 导入**：`parsePbn` 解析多副牌 → 自动建阶段/轮次/牌局（或导入到指定牌集）→ 写库；支持粘贴/文件。
- **牌桌分析**：客户端解析 PBN → `BridgeTable` 展示四家牌 → 双明手 Hook 调用 Worker 求解 → 候选牌 ±墩徽标 / 4×5 表；结果按牌局缓存 localStorage。
- **编辑器**：仅编辑「牌型」「叫牌」，清除与原有打牌/标签冲突的字段；首攻按叫牌与庄家推导。
- **导出**：`/api/export?board=|round=|collection=` 输出标准 PBN。
- **访问统计**：前端自动 `POST /api/analytics/view`，按 IP+UA+日期哈希生成匿名每日 visitor，不存原始 IP/UA；后台聚合看板。
- **AI / 识别**：服务端 `src/lib/server/ai.ts`、`vision.ts` 调用外部模型/识图服务，Key 只从环境变量读取，不落库、不下发客户端。

## 7. 部署与运行

- 生产：`https://hayato.oozora.top`，服务器 `root@47.100.51.219`，目录 `/www/wwwroot/hayato`，systemd 服务 `hayato`，Node `/www/server/nodejs/v22.20.0/bin`。
- 流程：本地备份 → 上传源码（排除 node_modules/.next/data/tmp/.git/.env*/tests-e2e）→ 线上 `npm run build` → `chown -R www:www .next public data` → `systemctl restart hayato` → 冒烟 + E2E。详见 `operations/deployment.md`。
- 运行约束：单实例 SQLite + 内存限流；服务端不做 DDS 计算，2C2G 可支撑日常/教学规模访问。后续多实例或高写入再迁移 PostgreSQL/Redis。

## 8. 已知风险与演进方向

- 部署重建会删除旧 `_next/static/chunks`，微信缓存旧 HTML 时会请求旧 chunk 404（日志已观察到）；可在部署时保留上一版静态 chunks 降低影响。
- 数据库备份为整库 `VACUUM INTO`，未做异地/定时；后续可加 cron + 对象存储保留。
- 用户体系上线后需补齐：会话清理、注册/上传限流、隐私与内容审核、个人牌集权限边界。
- 当前没有 `docs` 自动化校验；依靠提交规范与发布流程人工核对（后续可在 CI 增加文档存在性检查）。
