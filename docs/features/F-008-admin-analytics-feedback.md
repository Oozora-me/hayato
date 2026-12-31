---
id: F-008
title: 管理后台、访问统计与反馈
status: released
introduced: v0
last_updated: 2026-12-31
code:
  - src/components/admin/admin-console.tsx
  - src/components/admin/admin-login.tsx
  - src/components/admin/admin-boards.tsx
  - src/components/admin/admin-import.tsx
  - src/components/admin/admin-analytics.tsx
  - src/components/admin/admin-feedback.tsx
  - src/components/analytics-tracker.tsx
  - src/components/feedback-widget.tsx
  - src/lib/server/auth.ts
  - src/lib/server/api.ts
  - src/lib/server/analytics.ts
  - src/app/api/admin/...
tests:
  - tests/analytics.test.ts
  - tests/migrations.test.ts
  - tests-e2e/admin.test.mjs
related_decisions:
  - ADR-0002
---

# F-008 管理后台、访问统计与反馈

## 背景与问题
牌集/轮次/牌局需要在线维护与批量导入；站长需要反馈入口、访问趋势与错误可观察性。

## 目标与非目标
- 目标：单管理员登录；牌集/阶段/轮次/牌局 CRUD、分页筛选；PBN 批量导入（文件/粘贴，自动建阶段轮次）；反馈查看；访问统计看板；私密牌集在公开页不可见。
- 非目标（v0）：无多管理员/角色体系（规划在 F-011）；不做完整审计日志。

## 实现说明
- **认证**：内置管理员账号（默认 `admin`）使用 `hayato_session` 用户会话；`/admin` 管理员密码应急入口校验 `ADMIN_PASSWORD`（`timingSafeEqual`）后签发内置管理员账号的真实会话；旧 `bd_admin` Cookie 不再作为凭据并自动清理；默认密码 `bridge-admin` 仅本地；`requireAdminApi()` 保护管理 API；页面 `/admin` 登录态决定加载控制台。
- **后台导航**：页面主标题为「站点管理」；标签按「空间管理 → 牌集管理 → 牌局管理 → 导入 PBN → 用户管理 → 访问统计 → 反馈 → 服务器状态」排列并默认进入空间管理，页面说明同步覆盖全部管理模块；管理员登录后顶栏「管理后台」与「用户管理」标签显示待审核数量角标，后台顶部有「去审核」横幅。空间管理卡片展示该空间的关联牌集（公开/私密、个人牌集所有者、上传开关是否生效），并可跳转到牌集编辑弹窗或牌集页面；牌集管理里对所在空间未开启上传的牌集标注「允许上传（空间未开启）」。
- **内容管理**：`/api/admin/collections|boards|stages|rounds|import|publish`；列表支持搜索/筛选/分页，分页器在表格顶部；牌集新建/编辑改为弹窗表单（内部滚动、滚动锁定、Esc/遮罩关闭）；导入支持多副牌 PBN、自动建阶段/轮次、重复提示。
- **访问统计**：前端 `AnalyticsTracker` 对非 `/admin`、非 `/api` 页面 `POST /api/analytics/view`；`page_views` 按路径、来源、匿名 visitor（IP+UA+日期哈希）与 `user_id` 记录。`user_id` 由服务端根据 `hayato_session` 会话解析（不信任前端传参；会话无效/用户不存在时写入 NULL，用户被删除时外键 `ON DELETE SET NULL` 置空），用于区分登录用户与匿名访客；不保存原始 IP/UA。后台按上海时区日聚合 PV/UV、日趋势、热门页、来源；「登录用户活跃度」按用户聚合区间内浏览量、活跃天数（`date(created_at, '+8 hours')` 去重）、最近活跃时间与常访问页面，概览卡片补充今日/近 N 天登录用户浏览数与活跃登录用户数，「最近访问」列表展示登录用户（`data-recent-user`）或匿名访客。
- **反馈**：右下「反馈」弹窗 + 咖啡/打赏支持入口；`feedback` 表记录留言/联系方式/页面；后台查看；提交接口有限流。
- **安全**：管理 API 全部服务端鉴权；默认密码弱提示；`COOKIE_SECURE=1` 线上 HTTPS。

## 边界与错误处理
- 未登录访问 `/admin` 显示登录页；API 未授权返回 401/403。
- 空表/无数据展示空状态；导入格式错误逐文件/逐段提示；分页/筛选响应式可用。
- 埋点失败静默，不影响页面；统计看板排除管理/接口请求。

## 验收标准
- 管理员可登录、切换主题、管理牌集与牌局、导入 PBN、查看反馈与统计；退出/失效 Cookie 后拒绝访问。
- 公开页面不泄露私密牌集/牌局；`/events/default` 空态正常。

## 测试与验证
`tests-e2e/admin.test.mjs`（登录、空间下拉、牌集/导入/分页筛选箭头位置等）；线上冒烟验证 `/admin` 与埋点接口；本地 E2E 通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 / c74d57d | 后台初版、反馈、分类 | 手测 |
| 2026-12-24 | v0 | c894db8 | 访问统计看板、统一 Select/提示、文案精简 | E2E |
| 2026-12-25 | v0 | c1feca4 | 后台牌集空间选择、分页置顶 | E2E |
| 2026-12-25 | v0 | 1b3af1c | 更新日志入口弱化等 | E2E |
| 2026-12-26 | v1.1 | 见 releases/v1.1.md | 主标题改为「站点管理」、标签逻辑排序、页面说明更新、用户管理按空间筛选与主空间修改、内置管理员保护、待审核角标与横幅 | E2E |
| 2026-12-26 | v1.1 | fix/ui-interaction-polish | 标签改为空间 → 牌集 → 牌局 → 导入 → 用户 → 统计/反馈 → 服务器状态并默认空间管理 | E2E |
| 2026-12-26 | v1.1 | fix/space-collections-upload-gate | 空间管理展示关联牌集与上传开关状态；空间「允许上传」改名并作为上传总开关；牌集卡片/编辑弹窗标注空间未开启上传时开关不生效 | 单测/E2E |
| 2026-12-26 | v1.1 | fix/legacy-admin-session / fix/primary-space-ai-chat | 管理员认证统一为真实用户会话（应急密码签发内置管理员会话）；用户管理主空间可直接选择任意空间并自动加入未加入空间 | 单测/E2E |
| 2026-12-26 | v1.1 | fix/collection-modal-upload-gate | 牌集新建/编辑改为弹窗（最大高度 + 内部滚动 + 滚动锁 + Esc） | E2E |
| 2026-12-31 | v1.3 | feat/ux-analytics-icp | 迁移 `v1_04_page_views_user.sql` 增加 `page_views.user_id` 与索引；访问上报按服务端会话记录登录用户；后台新增「登录用户活跃度」与最近访问用户标识 | 单测/类型检查/E2E |
