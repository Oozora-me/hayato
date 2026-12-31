---
id: PD-P02
title: 练习场详细设计 P02 — 服务端接口契约
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# P02 服务端接口契约（路由 · 鉴权 · 错误码）

> 上位：`../02-architecture.md` §2.9、`../05-release.md` §1（访问控制）、P01（数据模型）、L04/L05/L08/L07（各包 API）。本文是练习场所有 HTTP 路由的**契约真源**：路径、方法、鉴权、请求/响应形状、错误码、限流。

## 1. 通用约定

- 风格沿用现有 `src/app/api/**/route.ts` + `src/lib/server/api.ts`：JSON 请求/响应；错误体为 `{ error: string, code?: string, details?: unknown }`，`apiError(message, status)` 产出的 `{ error }` 只是其子集；**成功响应直接返回业务 JSON 对象**（不套 `{ data }`）。
- 鉴权沿用现有会话 Cookie（`getViewer()` / `getCurrentUser()`）；所有写接口都做输入 zod 校验；所有 `/api/practice/**` 与 `/api/systems/**` 的写接口先过统一守卫（§2）。不做跨站 CORS 放开；沿用现有同源约定。
- 时间字段用 ISO 字符串（`nowIso()`）；分页用 `?limit=&cursor=`（cursor 为上一页最后一条的 `created_at` + `id` 的 base64url），默认 20、上限 100。
- 错误 HTTP 语义：`400` 参数/校验错误；`401` 未登录；`403` 无权限/未开放；`404` 不存在或不可见（不区分）；`409` 状态冲突；`413` 过大；`429` 限流；`500` 服务端异常。

## 2. 访问控制守卫（`src/lib/server/practice/access.ts`）

```ts
export interface PracticeAccess { requireLogin: boolean; allow: "admins" | "whitelist" | "all"; userIds: number[] }
export interface PracticeAccessState { access: PracticeAccess; allowed: boolean; loggedIn: boolean; llmEnabled: boolean }

export async function getPracticeAccess( viewer?: Viewer ): Promise<PracticeAccess>; // 读 settings + 代码默认兜底
export async function canUsePractice( viewer?: Viewer ): Promise<boolean>;
export async function getPracticeAccessState( viewer?: Viewer ): Promise<PracticeAccessState>;
  // 供页面 SSR 与 GET /api/practice/access；**不返回白名单 ids**
export async function requirePracticePage(): Promise<{ viewer: Viewer; user: SessionUser | null; denied?: "forbidden" | "login" }>;
export async function guardPracticeApi(opts?: { requireLogin?: boolean }): Promise<NextResponse | Viewer | null>;
  // 返回 NextResponse 表示已拒绝；返回 Viewer 表示通过（携带 userId/isAdmin/status）
```

**校验顺序（任何练习场接口一致，见 05-release §1）**

1. `allow` 准入：`admins` → `viewer.isAdmin`；`whitelist` → 管理员或 `viewer.userId ∈ userIds`；`all` → 通过。不通过 → `403 { code: "PRACTICE_FORBIDDEN", error: "练习场暂未开放" }`。
2. `requireLogin`（或接口本身要求登录）且未登录 → `401 { code: "LOGIN_REQUIRED", error: "请先登录" }`。
3. 具体接口权限：所有者校验 / builtin 管理员校验 / `status === 'active'`（保存为牌局等）。
4. 访问拒绝的响应**不包含名单、不提示“你不在名单里”以外的信息**；页面请求由服务端返回 403 友好页（P03）。

**限制与配置读取**
- 管理员判断用 `viewer.isAdmin`，白名单匹配用 `viewer.userId`；待审核用户（`status='pending'`）能进练习场、能建体系？**不能保存为牌局**；体系创建也不允许 pending（与上传个人牌集权限一致）——统一以 `isActiveUser(user)` 判定（`status === 'active'`）。
- `settings` 读取：`practice_access`（JSON，缺省 `{requireLogin:false, allow:"admins", userIds:[]}`）、`practice_require_login`（兜底同步，见 P01）、`practice_llm_enabled`。

## 3. 路由总表

| 路由 | 方法 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `/api/practice/access` | GET | 公开 | 当前访问状态（不含名单） |
| `/api/practice/sessions` | GET / POST | 登录 + 练习场准入 | 记录列表 / 保存一条记录 |
| `/api/practice/sessions/[id]` | GET / PATCH / DELETE | 所有者 | 读取 / 追加 dd·llm·状态 / 删除 |
| `/api/practice/sessions/[id]/save-board` | POST | 登录 + active | 保存为牌局（幂等） |
| `/api/practice/advice` | POST | 登录 + 准入 + LLM 开关 + 额度 | LLM 可选增强（阶段 2） |
| `/api/systems` | GET / POST | 列表公开读 / 创建：登录 + active + 准入 | 体系列表 / 从来源复制创建 |
| `/api/systems/[slug]` | GET | 公开或所有者或管理员 | 体系详情（含 definition） |
| `/api/systems/[id]` | PATCH / DELETE | 所有者（非 builtin） | 编辑（版本+1）/ 软删除 |
| `/api/practice/systems/[id]/analyze` | POST | 所有者或管理员 | 质量分析（阶段 3，L08） |
| `/api/admin/practice/settings` | GET / PUT | 管理员 | 访问策略 / 引擎参数 / LLM 开关 |
| `/api/admin/systems/[id]` | PATCH / DELETE | 管理员 | 编辑预置体系（版本+1）/ 下架公开体系 |

> 列表/搜索用户复用现有 `GET /api/admin/users?q=`（管理后台白名单维护用），不新增接口。

## 4. 接口契约

### 4.1 `GET /api/practice/access`

响应 200：
```json
{ "allowed": true, "requireLogin": false, "loggedIn": false, "llmEnabled": false }
```
- `allowed` = 当前访问者命中准入（管理员恒 true）；未登录时按 `allow` 判断（`admins`→false，`all`→true）。
- 页面 SSR 直接调用 `getPracticeAccessState(getViewer())`，不强制走该接口（接口供客户端刷新状态/调试）。

### 4.2 `POST /api/practice/sessions`（保存记录）

请求体（zod `CreateSessionBody`）：
```json
{
  "mode": "no-opponent",
  "userSeat": "S", "dealer": "N", "vulnerability": "None",
  "seed": "seed-string", "dealSpec": { "...": "DealSpec 纯 JSON" }, "deal": { "N": {"S":["A","K"],"H":[],"D":[],"C":[]}, "...": "..." },
  "ns": { "systemId": 1, "version": 3, "overrides": {} },
  "ew": null,
  "engineConfig": { "...": "EngineConfig" },
  "calls": ["P", "1C"],
  "decisions": [ { "...": "CallDecision" } ],
  "contractLabel": "3NT", "status": "auction_ended",
  "dd": null, "llm": null
}
```
校验（400 `VALIDATION_FAILED` + `details` 路径列表）：字段 zod；`calls` 合法叫牌序列；`decisions.length === calls.length` 且每项 `seat === seatAtTurn(dealer, i)`；引用的 `systemId/version` 存在（`bidding_system_versions`）；`mode==='no-opponent'` 时 `ew === null`；`deal` 完整合法；`dealSpec` 通过 `validateDealSpec`（若服务端引入该包；否则结构 zod 校验，见 §7 说明）。

响应 201：`{ "id": 123 }`。
- 数量上限：单用户未删除记录 > 2000 条 → `409 { code: "SESSION_LIMIT" }`（P01 §7）。
- 限流：`hitRateLimit('practice:session:create:'+userId, 60, 60_000)` → 429 `RATE_LIMITED`。
- 重复提交防护（可选，阶段 1 可不做）：客户端在提交期间的按钮禁用 + 本地草稿标记；同一 `seed + deal` 允许重复记录（视为两次练习）。

### 4.3 `GET /api/practice/sessions`

查询：`limit`（默认 20，≤100）、`cursor`。仅返回 `user_id = 当前用户` 且未删除的记录摘要：
```json
{ "items": [ { "id": 123, "createdAt": "2026-12-31T12:00:00Z", "mode": "no-opponent", "userSeat": "S",
  "contractLabel": "3NT", "status": "reviewed", "hasDd": true, "savedBoardId": 45, "dealPreview": "N:..." } ],
  "nextCursor": "..." }
```
`dealPreview` 为紧凑 PBN（四手）供列表展示缩略牌型（可省略，列表默认显示牌型点力摘要）。

### 4.4 `GET /api/practice/sessions/[id]`

所有者（或管理员只读支持？**仅所有者**，管理员不开放跨用户读取，避免隐私面）。响应 = 创建时的全部字段 + 服务端字段（`id, createdAt, updatedAt, savedBoardId`）。404 统一 `{ code: "NOT_FOUND" }`（非所有者同样 404，不泄露存在性）。

### 4.5 `PATCH /api/practice/sessions/[id]`

只允许**追加/状态迁移**，不允许改写牌/叫牌/体系引用：
```json
{ "status": "reviewed", "dd": { "table": { "...": "DdTable" }, "viewedAt": "..." },
  "contractLabel": "3NT", "llm": [ { "...": "llm_json 数组追加" } ], "play": null }
```
- `contractLabel` 仅当原为 NULL 或相同值时允许写（改不了已存的）。
- `status` 迁移：`auction_ended → reviewed → played`（不允许回退）；`dd` 写入时若 `status=auction_ended` 自动置 `reviewed`（或由客户端显式给）。
- 请求体含 `deal/calls/decisions/seed/mode/userSeat/ns/ew/engineConfig` 任一字段 → `400 { code: "IMMUTABLE_FIELD" }`。
- `llm` 为**追加**语义（`llm_json` 数组尾部追加，服务端限制总长 ≤ 64KB → `413`）；其余字段覆盖写。
- 响应 200 `{ "ok": true, "status": "reviewed" }`。限流 120/min。

### 4.6 `DELETE /api/practice/sessions/[id]`

所有者；硬删除行；响应 200 `{ "ok": true }`。已保存牌局不受影响（`boards` 独立，session 删除后 `saved_board_id` 随行消失）。

### 4.7 `POST /api/practice/sessions/[id]/save-board`

前置：所有者 + `user.status === 'active'`（否则 403 `{ code: "PENDING_READONLY", error: "账号待审核，暂不能保存为牌局" }`）。
行为：
1. 若 `saved_board_id` 已非空且对应 `boards` 行仍在 → 直接返回 200 `{ "boardId": 45, "alreadySaved": true }`（幂等）。
2. 定位当前用户的**个人牌集**：`SELECT id FROM collections WHERE owner_user_id = ? AND is_personal = 1 AND space_id = (主空间 id)`；主空间 = 用户 `space_members.is_primary = 1` 的空间（沿用 `src/lib/server/users.ts` 现有逻辑/查询，不新造概念）。找不到 → `409 { code: "NO_PERSONAL_COLLECTION" }`。
3. 组装 `boards` 行（在一个事务里）：`collection_id` = 个人牌集 id；`board_no` = 该牌集当前 `max(board_no)+1`；`dealer/vulnerable` 来自 session；`contract` = `contract_label`；`declarer` 由 `deriveContract(calls, dealer)`（`decisions_json` 存有引擎推导，或服务端用 `@hayato/bridge-core` 重算）；`result` = 若 `dd_json` 含结果则按实际定约取庄家墩数（`tricks - 6` 的带方向值，按现有 boards 约定）否则 NULL；`ns_score` = 有 `dd_json` 时用 `scoreContract` 计算否则 NULL；`scoring` = `'IMP'`（或沿用现有空串约定，实现时对齐现有录入路径）；`pbn` = 用 `@hayato/bridge-core` 生成含 `[Deal]/[Dealer]/[Vulnerable]/[Auction]` 的 PBN（Play 段阶段 4 再加）；`has_play=0`；`tags_json` 保持现有默认。
4. `tags` 查 `slug='practice'` 的 id（迁移已种；缺失则按代码兜底插入）→ `INSERT OR IGNORE INTO board_tags (board_id, tag_id, source, created_by) VALUES (?, ?, 'manual', ?)`。
5. `UPDATE practice_sessions SET saved_board_id = ?, updated_at = ? WHERE id = ?`。
响应 200 `{ "boardId": 45, "alreadySaved": false }`。
限流 30/min。

### 4.8 `POST /api/practice/advice`（阶段 2）

前置：`guardPracticeApi({ requireLogin: true })`；`practice_llm_enabled === '1'`；调用方在 payload 里可带 `{ enabled: true }`（用户本局开关，未开则服务端直接返回降级）。
请求：`{ "kind": "polish" | "diagnose" | "suggest" | "dealSpec" | "systemDraft" | "explain", "sessionId"?: 123, "payload": { ... } }`（`payload` 为该 kind 的 `AdviceRequest` 去掉 `kind` 的部分，L07）。
响应 **统一 200**（可降级）：
```json
{ "ok": true, "result": { "kind": "polish", "text": "..." } }
{ "ok": false, "code": "LLM_DISABLED", "message": "可选建议未开启" }
```
`code` ∈ `LLM_DISABLED` | `AI_QUOTA_EXCEEDED` | `RATE_LIMITED` | `ADVICE_UNAVAILABLE` | `ADVICE_INVALID` | `ADVICE_TOO_LARGE`。
仅请求体结构非法返 400；未登录/未授权按守卫返 401/403。
服务端流程：`buildAdvicePrompt` → 上游模型（复用现有 AI Key/额度体系，ADR-0005；练习场独立记账，`ai_usage` 复用或新桶；超时 8s）→ `parseAdviceResponse` → 若 `sessionId` 给出且为当前用户所有，把 `{ kind, promptVersion, model, requestDigest, result, accepted: null, at }` 追加到 `llm_json`（失败则记 `{ kind, code, at }`，不存模型原文之外的敏感内容）。
限流：`hitRateLimit('practice:advice:'+userId, 20, 60_000)` + 现有 AI 额度；匿名不可用。

### 4.9 体系接口

**`GET /api/systems?scope=public|mine&limit=&cursor=`**（公开读；`mine` 需登录）
- `scope=public`（默认）：`is_deleted=0 AND (is_builtin=1 OR is_public=1)`；按 `is_builtin DESC, updated_at DESC`；返回
  `{ items: [{ id, slug, name, description, isBuiltin, isPublic, version, ownerName?, updatedAt }], nextCursor }`。
- `scope=mine`：需登录（不要求练习场准入？**要求**：体系管理属于练习场功能，过 `canUsePractice`），`owner_user_id = viewer.userId AND is_deleted=0`，含私有。

**`GET /api/systems/[slug]`**：可见性：`is_builtin=1 OR is_public=1` 任何人可读；否则仅所有者或管理员（其他 404）。软删除 → 404（管理员 404 或可见？**404**，管理用 id 接口）。响应：
```json
{ "id": 1, "slug": "two-over-one-gf", "name": "2/1 Game Forcing", "description": "", "version": 3,
  "isBuiltin": true, "isPublic": true, "isOwner": false, "canCopy": true, "updatedAt": "...",
  "definition": { "schemaVersion": 1, "...": "SystemDoc" } }
```

**`POST /api/systems`**（登录 + 练习场准入 + active）
请求：`{ "baseSystemId": 1, "name": "我的 2/1 变体" }`（`baseSystemId` 也接受 slug 字符串）。校验：base 可见（预置 / 公开 / 自己的；否则 404）；`name` 1–60 字符。行为：复制 base 的**最新** `definition_json` 为新体系（`owner_user_id=viewer.userId`, `is_builtin=0`, `base_system_id=base.id`, `is_public=0`, `version=1`），生成唯一 `slug`（`slugify(name)` 冲突追加 `-2`、`-3`…；中文名退化为 `system-<id>` 形式）；同步写 `bidding_system_versions(version=1)`。响应 201 `{ "id": 9, "slug": "my-21-variant" }`。限流 30/min。

**`PATCH /api/systems/[id]`**（所有者；builtin 仅管理员走 admin 路由）
请求（任意子集）：`{ "name"?, "description"?, "definition"?, "isPublic"? }`。
- `definition` → `@hayato/bridge-system` `importJson`/normalize → `validateSystem`（errors 必须 0，否则 422 `{ code: "SYSTEM_INVALID", details: issues }`）→ 版本 +1 → 更新 `definition_json` 并追加 `bidding_system_versions`（事务）。
- 只改 `name/description/isPublic` 不改版本、不写版本表。
- 改名不改 `slug`（链接稳定）。
- 响应 200 `{ "ok": true, "version": 4 }`。限流 30/min；body ≥ 256KB → 413。

**`DELETE /api/systems/[id]`**（所有者，builtin 禁止 403 `BUILTIN_READONLY`）：软删除 `is_deleted=1, is_public=0, slug = slug || '-deleted-' || id`；保留版本行（历史练习可回放）。响应 `{ "ok": true }`。

**`POST /api/practice/systems/[id]/analyze`**（阶段 3，L08 §9；所有者或管理员）
请求：`{ "version"?: 3, "smt"?: true }`（`smt` 默认 true，服务端跑 Z3）；未给 version → 当前版本；version 不存在 404。响应 200 `AnalysisReport`（Z3 不可用/超时 → 200 + `degraded`，不 5xx）。限流 10/min（按用户），并设置总预算 20s（L08）。

### 4.10 管理端

**`GET /api/admin/practice/settings`**（管理员，`requireAdminApi()`）响应：
```json
{ "access": { "requireLogin": false, "allow": "admins", "userIds": [12] },
  "whitelistUsers": [ { "id": 12, "username": "alice", "displayName": "Alice" } ],
  "engineConfig": null, "defaultEngineConfig": { "...": "内置默认" },
  "llmEnabled": false, "requireLogin": false }
```
**`PUT /api/admin/practice/settings`**（管理员）请求（部分更新）：
```json
{ "requireLogin": true,
  "access": { "allow": "whitelist", "userIds": [12, 15] },
  "engineConfig": { "...": "EngineConfig 子集（缺省字段用内置默认补全）" },
  "resetEngineConfig": true,
  "llmEnabled": false }
```
校验：`allow` 枚举；`allow==='whitelist'` 时 `userIds` 必填且全部存在（不存在 → 400 `UNKNOWN_USER`）；`allow!=='whitelist'` 仍可保存 userIds（保留名单）；`engineConfig` 用 `EngineConfig` zod（非法 → 400 `INVALID_ENGINE_CONFIG`，**拒绝入库**）；`resetEngineConfig: true` 清空为 NULL；`requireLogin` 同步写 `practice_access.requireLogin` 与 `practice_require_login`。响应 200 = GET 的形状。
限流 60/min。所有修改写一条服务端日志（谁、改了哪些 key；不记名单内容以外的敏感信息——名单本身就是管理数据）。

**`PATCH /api/admin/systems/[id]`**（管理员）
请求：`{ "definition"?, "isPublic"?, "takedown"?: true }`。`definition` 变更走与 `PATCH /api/systems/[id]` 相同校验/版本 +1（对 builtin 允许；对用户体系也可用，视为管理员修正）；`takedown: true` → `is_public=0, taken_down_at=now`（builtin 不可下架 400 `BUILTIN_NOT_TAKEDOWN`）。响应 `{ "ok": true, "version": n }`。

**`DELETE /api/admin/systems/[id]`**：下架/删除用户公开体系（软删，owner 通知无）；builtin 禁止。

## 5. 错误码汇总

| code | HTTP | 场景 |
| --- | --- | --- |
| `PRACTICE_FORBIDDEN` | 403 | 访问策略未命中（页面与 API 同码） |
| `LOGIN_REQUIRED` | 401 | 需要登录 |
| `PENDING_READONLY` | 403 | 待审核用户执行保存为牌局/创建体系等写操作 |
| `VALIDATION_FAILED` | 400 | 请求体 schema/一致性校验失败（带 `details`） |
| `IMMUTABLE_FIELD` | 400 | PATCH session 试图改不可变字段 |
| `NOT_FOUND` | 404 | 记录/体系不存在或不可见（不区分） |
| `FORBIDDEN` | 403 | 非所有者/非管理员操作 |
| `BUILTIN_READONLY` | 403 | 普通用户修改/删除预置体系 |
| `SYSTEM_INVALID` | 422 | 体系定义未过 `validateSystem`（errors 列表） |
| `SYSTEM_FORMAT` | 400 | definition 不是合法 SystemDoc（解析失败） |
| `CONFLICT` / `UNKNOWN_USER` / `SESSION_LIMIT` / `NO_PERSONAL_COLLECTION` | 400/409 | 见各接口 |
| `INVALID_ENGINE_CONFIG` | 400 | 引擎参数校验失败 |
| `PAYLOAD_TOO_LARGE` | 413 | 请求体/字段超限 |
| `RATE_LIMITED` | 429 | 限流 |
| `LLM_DISABLED` / `AI_QUOTA_EXCEEDED` / `ADVICE_UNAVAILABLE` / `ADVICE_INVALID` / `ADVICE_TOO_LARGE` | 200 body | `/api/practice/advice` 的降级结果 |

## 6. 页面 SSR 与接口的一致性

- 页面（`/practice`、`/practice/records`、`/systems*` 编辑、管理后台练习场设置）在服务端组件里调 `requirePracticePage()` / `getPracticeAccessState(viewer)`，与 API 共用 `src/lib/server/practice/access.ts`；**禁止只在导航隐藏**。
- 未授权页面：`/practice`、`/practice/records` 返回 403 友好页；未登录且 `requireLogin` 时跳登录页（带 `next` 参数，沿用现有登录跳转方式）。`/systems`、`/systems/[slug]` 的公开只读不受练习场准入限制（D-001：公开体系匿名可读）。
- 所有页面取数优先用服务端组件直连 `src/lib/server/practice/*` 查询函数，客户端交互走 §4 接口；CSR 与 SSR 使用同一校验函数，不出现两套判定。

## 7. 实现说明与边界

- **服务端是否依赖领域包**：`save-board` 需要 `@hayato/bridge-core`（`deriveContract`/`scoreContract`/PBN 生成）；`PATCH /api/systems` 需要 `@hayato/bridge-system`（`validateSystem`/`importJson`）。workspace 包可直接被 Next 服务端引用（`transpilePackages`）。`create-session` 的 `dealSpec` 校验阶段 1 用 zod 结构校验 + `validateDealSpec`（`@hayato/bridge-deal` 纯 TS 可服务端跑，无 WASM）。
- **保存为牌局的 `boards` 字段细节**（`scoring` 取值、`result` 的符号约定）以现有录入路径 `src/lib/server/importer.ts` / `queries.ts` 为准，实现时对齐并写进迭代记录；PBN 生成复用/迁入 `dealToPbn` + 现有 `AuctionCall` 序列化。
- **LLM 上游调用**复用现有 `src/app/api/ai/chat` 的模型客户端/Key 读取方式；本接口不暴露模型信息给未登录者。
- **幂等**：`save-board` 幂等；`PATCH systems` 的版本增量每次请求都 +1（无 ETag/乐观锁，阶段 1 足够；若并发编辑风险显现再加 `expectedVersion` 冲突 409——列入后续）。
- **测试**：每个接口在 `tests/api/` 有正反路径用例（未登录/未授权/待审核/非所有者/正常）；E2E 覆盖主流程（P03/P04）；`/api/admin/practice/settings` 的 `engineConfig` 校验正反例；限流用短窗口测试（或注入时钟）。
