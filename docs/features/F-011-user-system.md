---
id: F-011
title: 用户体系与空间权限
status: released
introduced: v1
last_updated: 2026-12-26
code:
  - src/lib/server/users.ts
  - src/lib/server/access.ts
  - src/lib/server/auth.ts
  - src/lib/server/passwords.ts
  - src/lib/server/captcha.ts
  - src/app/api/auth/
  - src/app/api/me/
  - src/app/api/admin/users/
  - src/app/api/admin/spaces/
  - src/app/(site)/login/page.tsx
  - src/app/(site)/register/page.tsx
  - src/app/(site)/me/page.tsx
  - src/components/admin/admin-users.tsx
  - src/components/admin/admin-spaces.tsx
tests:
  - tests/auth.test.ts
  - tests/users.test.ts
  - tests/migrations.test.ts
  - tests-e2e/auth.test.mjs
related_decisions:
  - ADR-0002
  - ADR-0004
---

# F-011 用户体系与空间权限

## 背景与问题
空间原本只是公开内容容器，没有普通用户账号。开放注册后需要让用户归属一个或多个主空间、在空间内只读浏览或管理内容，并能上传自己的牌局；同时要控制注册与上传带来的存储/内容风险，并让管理员可审核、禁用与分配权限。

## 范围（v1 已实现）
- 账号：用户名（唯一、忽略大小写）+ 手机号（唯一、11 位格式校验，不做短信验证）+ 密码（scrypt 哈希）+ 图形验证码（SVG 算式）；注册后进入**待审核（pending）**。
- 审核：站点管理员在「管理后台 → 用户管理」审核通过（`approve`）或拒绝（`disable`）；用户管理支持按所属空间（含「未加入空间」）筛选，状态计数随筛选联动；支持在用户已加入的空间中更改主空间（`set_primary_space`，唯一主空间）；注册页提示未找到所需空间时可联系系统管理员。审核通过前账号可登录只读浏览，但所有写操作被服务端拒绝（403）。
- 管理员保护：首次启动自动创建的内置管理员账号（最小 id 的管理员，默认 `admin`）不可禁用、不可降级为普通用户；后续通过「设为管理员」新增的站点管理员可以被禁用或降级，但仍保留「至少一个可用管理员」兜底校验。
- 待审核提醒：管理员登录后，顶栏「管理后台」入口与后台「用户管理」标签显示待审核数量角标；后台顶部显示待审核横幅与「去审核」快捷入口，审核/拒绝后角标与横幅实时更新并刷新站点布局。
- 审核通过：状态变为 `active`，并自动在用户的各允许上传空间创建个人牌集；管理员可禁用/启用、重置密码、调整角色。
- 空间管理界面：公开空间 / 开放注册 / 允许上传三项配置使用开关控件，保存反馈使用底部 Toast；添加已有用户表单改为自适应网格（用户列 / 角色列 / 添加按钮对齐）；每个空间卡片展示关联牌集（公开/私密、个人牌集与所有者、上传开关是否生效），可直接跳转编辑或查看牌集。
- 主空间管理：用户管理列表始终显示「主空间」下拉，列出全部空间；管理员可直接更改任一用户的主空间，选择尚未加入的空间时自动将该用户以只读成员加入并设为主空间（始终唯一主空间）；审核通过用户在主空间允许成员上传时自动补建个人牌集。
- 空间权限：`space_members` 三级角色 `owner / editor / viewer`；`spaces` 增加 `allow_register`、`allow_member_upload`、`is_public` 开关，在「空间管理」维护成员与开关。`allow_member_upload` 是空间上传总开关，关闭后空间内所有牌集（含个人牌集与已开启 `allow_upload` 的普通牌集）都不能接收上传，站点管理员也不例外。默认：专业赛事空间 / Oozora空间公开、不开放注册、不允许上传；合工之家空间公开、开放注册、允许上传（`v1_02` 迁移落地）。
- 个人牌集：每人每空间最多一个（部分唯一索引），`slug = u-{userId}-{spaceId}`，标题默认 `{displayName}的牌集`，分类「个人牌集」，默认公开；本人可在 `/me` 改名、切换私密（仅本人 + 站点管理员可见）。
- 上传：`listUploadTargetsForViewer` 只返回当前用户有上传权限的空间与牌集，并按「主空间优先 → 空间 `sort_order` → 同空间个人牌集优先」排序；本地牌库界面始终先选空间（默认选中主空间）再选目标牌集。空间 `allow_member_upload=1` 是所有上传的总开关：关闭时该空间不会出现在上传空间列表，任何牌集都不会列出、接口直接拒绝（403）。开启后，普通用户只能上传到自己的个人牌集（需仍是空间成员）；空间 owner/editor 仅可上传到所在空间内有编辑权限、同时公开且开启 `allow_upload` 的非个人牌集；站点管理员可上传允许上传空间内公开且开启 `allow_upload` 的非个人牌集或自己的个人牌集；关闭 `allow_upload` 的非个人牌集不会列出，接口直接拒绝（403）；按用户+IP 限流 30 次 / 10 分钟。
- 管理入口：顶栏与页脚「管理后台」仅管理员登录后显示；`/admin` 管理员密码应急入口校验通过后签发内置管理员账号的真实 `hayato_session` 会话，旧 `bd_admin` Cookie 不再作为登录凭据并自动清理（避免“未登录却出现管理后台/上传目标”的幽灵状态）。

## 目标与非目标
- 目标：注册/登录/退出、待审核只读、管理员审核、账号页、空间成员与开关、个人牌集与上传、用户/空间后台管理、权限回归。
- 非目标（后续迭代）：短信/邮箱找回密码、邀请码注册、用户自建空间、评论社区、单牌集 ACL、第三方登录。

## 账号与会话
- `users`：`id, username UNIQUE COLLATE NOCASE, phone UNIQUE, display_name, password_hash(scrypt), role('user'|'admin'), status('pending'|'active'|'disabled'), created_at, last_login_at`。
- `sessions`：只存 token 的 SHA-256 与过期时间（30 天），Cookie `hayato_session`（httpOnly、SameSite=Lax、Path=/、`COOKIE_SECURE=1` 时 Secure）。禁用/重置密码立即删除会话；解析会话时也会校验用户状态（`disabled` 失效，`pending` 可只读）。
- 内置管理员账号：首次启动自动创建用户名 `ADMIN_USERNAME`（默认 `admin`）、密码 `ADMIN_PASSWORD`（本地默认 `bridge-admin`）的 `role=admin, status=active` 账号；不覆盖已有管理员。管理员通过 `/login` 登录后可见「管理后台」；`/admin` 仍可用管理员密码应急登录（以内置管理员真实账号会话进入）。
- 图形验证码：`src/lib/server/captcha.ts` 内存保存答案哈希 + 5 分钟 TTL，一次性消费；`GET /api/auth/captcha` 返回 SVG；注册必须校验，登录失败 3 次（账号）或 8 次（IP）后强制校验。
- 限流：注册 20 次/小时/IP；登录 80 次/10 分钟/IP；改密 10 次/30 分钟/用户；验证码 120 次/10 分钟/IP；上传 30 次/10 分钟/用户+IP。

## 写权限边界
- `pending`：仅可读；`PATCH /api/me`（改名/改密）、`PATCH /api/me/collections/:id`、`POST /api/admin/publish` 返回 403，提示「账号待审核」。
- 空间可见性：公开空间所有可见；私密空间仅空间成员与站点管理员可见。
- 牌集可见性（`src/lib/server/access.ts`）：
  - 普通牌集：公开空间下的公开牌集所有可见；空间成员可读空间内非公开牌集；私密空间仅成员可见。
  - 个人牌集：公开时按普通公开内容处理（仍受空间可见性约束）；私密时仅本人 + 站点管理员。
- 页面、API 与 `/api/export` 共用同一 `Viewer`/`canViewCollection` 校验；不允许只隐藏前端。

## 数据迁移（v1）
- 迁移文件：`db/migrations/v1_01_users_permissions.sql`（新增 `users / sessions / space_members`、`collections.owner_user_id / is_personal`、`spaces.allow_register / allow_member_upload`、索引；首期仅合工之家空间 `allow_register=1`）。
- v1.1 追加 `db/migrations/v1_02_default_space_permissions.sql`：明确三个内置空间默认开关——专业赛事空间 / Oozora空间公开、不开放注册、不允许成员上传；合工之家空间公开、开放注册、允许成员上传。
- 旧库升级只做增量列/表，不重建数据；管理员账号由应用启动时补建（依赖运行时 `ADMIN_PASSWORD`）。
- 上线前对 stg/prod 先 `npm run backup`，部署后核对 collections/boards/rounds/stages 数量不变。

## 验收标准
- 注册 → `pending`，只读可用，写接口全部 403，不创建个人牌集；管理员审核通过后 `active` 并自动创建 `u-{userId}-{spaceId}` 个人牌集。
- 私密空间对匿名/非成员不可见；私密个人牌集仅本人+管理员；匿名公开浏览与 v0 一致。
- 禁用用户/重置密码后旧会话失效；最后一个管理员不可被禁用或降级。
- 管理员后台可完成用户审核、禁用启用、重置密码、角色调整、按空间筛选、更改主空间、空间开关与成员角色维护；内置管理员不可禁用或降级；顶栏管理入口仅管理员可见。
- 单元测试 + 本地/预发布 E2E（含注册审核上传）通过。

## 测试与验证
- 单测：`tests/auth.test.ts`（scrypt/验证码）、`tests/users.test.ts`（审核流程、个人牌集命名、会话、可见性、上传目标空间字段与主空间优先排序、主空间自动加入与唯一性、内置管理员保护）、`tests/migrations.test.ts`（新库、重复执行、旧库升级）。
- E2E：`tests-e2e/auth.test.mjs`（匿名无管理入口、旧 `bd_admin` Cookie 失效、应急密码登录签发真实管理员会话并退出、管理员登录/用户与空间/服务器状态、注册→待审核→审核→自动建个人牌集→空间编辑者越权上传 403→上传→切私密/公开）；注册写流程仅在 `E2E_ALLOW_REGISTER=1` 时执行。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-26 | 设计稿 | 3c0a5b1 | 确认产品方向，形成设计草案 | 已补齐文档体系 |
| 2026-12-26 | 定稿 | f027024 | 确认图形验证码、首个主空间=合工之家、私密仅本人+管理员、上传直接公开 | 待实现 |
| 2026-12-26 | v1 | 见 releases/v1.md | 实现账号、待审核与管理员审核、个人牌集、空间角色、用户/空间后台；Schema 改为 `db/migrations` 版本化 SQL | 单测 115 通过；本地与 stg E2E、prod 冒烟通过 |
| 2026-12-26 | v1.1 | 见 releases/v1.1.md | 新增 `v1_02_default_space_permissions.sql`：专业赛事 / Oozora 不开放注册与上传，合工之家开放注册与上传；用户管理支持按空间筛选；注册页补充联系管理员提示 | 单测 / E2E 回归（主空间切换、内置管理员按钮禁用、待审核提醒角标与横幅） |
| 2026-12-26 | v1.1 | fix/space-collections-upload-gate | 空间管理展示关联牌集与上传开关状态；空间「允许上传」升级为上传总开关，关闭时管理员也不能上传到该空间牌集（修复管理员仍可上传 Oozora「牌友上传」）；牌集编辑弹窗提示空间未开启上传时开关不生效 | 单测 / E2E |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 新增 `users.tier`（normal / vip）与 `users.is_founder`；后台用户管理可按等级筛选并设置充值/创始版（`set_tier` / `set_founder`）；顶栏与 `/me` 展示徽章；充值/创始版在 AI 权限中按最高等级处理（详见 F-013、F-014） | 单测/类型检查/构建 |
