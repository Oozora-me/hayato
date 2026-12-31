---
id: F-014
title: 用户等级、创始版与打赏墙
status: released
introduced: v1.2
last_updated: 2026-12-27
code:
  - src/lib/server/users.ts
  - src/lib/server/supporters.ts
  - src/app/api/admin/users/[id]/route.ts
  - src/app/api/admin/supporters/route.ts
  - src/app/api/admin/supporters/upload/route.ts
  - src/app/api/supporters/route.ts
  - src/app/api/supporters/avatar/[name]/route.ts
  - src/components/admin/admin-users.tsx
  - src/components/admin/admin-supporters.tsx
  - src/components/support-link.tsx
  - src/app/(site)/page.tsx
  - src/app/(site)/me/page.tsx
  - src/components/auth/me-panel.tsx
  - src/components/site-chrome.tsx
tests:
  - tests/users.test.ts
  - tests/supporters.test.ts
  - tests/migrations.test.ts
related_decisions: []
---

# F-014 用户等级、创始版与打赏墙

## 背景与问题
站点希望区分普通注册用户与充值打赏用户：充值用户与早期支持者（创始版）应获得更高 AI 额度和 DeepSeek 可选权限，并能在界面看到身份徽章。同时打赏渠道原仅爱发电（抽佣 6%），需要补充微信打赏；早期支持者希望在首页获得弱化的公开致谢，但头像/名称等资料要能由管理员在后台维护。

## 目标与非目标
- 目标：后台可设置用户等级（普通 / 充值）与创始版标识；顶栏与个人中心展示徽章；打赏弹窗保留爱发电并展示微信打赏收款码；首页底部弱化展示打赏墙；后台可维护打赏墙内容与头像。
- 非目标：不做微信转账自动到账/截图审核或金额对账（用户澄清只需要展示收款码，不收集转账记录）；不做在线支付、订单或自动升级 VIP；不做用户自行编辑打赏墙。

## 用户等级与创始版
- 数据：`users.tier TEXT NOT NULL DEFAULT 'normal'`（`normal` | `vip`）、`users.is_founder INTEGER NOT NULL DEFAULT 0`（迁移 `v1_03`）；新增索引 `idx_users_tier`。
- 权益：`isFounder` 与 `tier='vip'`、`role='admin'` 在 AI 权限中等价于最高等级 `vip`（见 F-013）；创始版主要用于徽章与身份展示，可在后台独立设置/取消，不强制改变 `tier`。
- `SessionUser` 增 `tier` 与 `isFounder`，`getCurrentUser()` / `resolveSession()` / `listAdminUsers()` 全部返回；`/api/auth/me`、`/me` 页面、`MePanel` 与 `site-chrome` 顶栏用户胶囊展示「充值」「创始版」徽章，其中充值用户徽章带皇冠（Crown）图标。
- 后台「用户管理」：新增等级筛选（全部 / 普通 / 充值 / 创始版），用户行显示徽章；用户卡片只保留「编辑」按钮，点击打开用户编辑弹窗（`data-admin-user-modal`，支持 Esc / 遮罩关闭）：弹窗内分「用户类型与身份」（普通 / 充值、创始版、角色）、「主空间与所属空间」、「手机号」、「账号状态」（审核通过 / 启用 / 拒绝 / 禁用）、「重置密码」与「删除用户」六块，会话状态与操作提示也在弹窗内展示；操作走 `PATCH /api/admin/users/[id]`（`set_tier` / `set_founder` / `set_role` / `set_primary_space` / `set_phone` / `approve` / `enable` / `disable` / `reset_password`），删除走 `DELETE /api/admin/users/[id]`。手机号编辑回填完整号码（列表仍脱敏展示），保存前校验 11 位格式与唯一性；删除用户在一个事务内清理会话、空间成员关系、AI 用量记录与空的个人牌集，内置管理员、当前登录账号与最后一个可用管理员不可删除，个人牌集中仍有牌局时拒绝删除并提示先清空。「空间管理」的空间卡片同样收起为「编辑空间」打开弹窗（`data-admin-space-modal`）：基本设置三个开关在弹窗内修改后点「保存设置」统一提交，关联牌集与空间成员在弹窗内维护。

## 打赏与打赏墙
- 数据库 `supporters`：`id, display_name, avatar_url, message, badge, amount_label, is_visible, sort_order, created_at, updated_at`。迁移 `v1_03` 初始化两条基准记录「大师兄 / 多变」（2026-12-28 按用户更新的打赏墙信息固化，后续新库以此为基准；已有库中后台修改不会被覆盖），头像分别为 `/supporters/support-1.jpg`、`/supporters/support-2.jpg`（处理为 240×240 JPEG，随仓库提交在 `public/supporters/`）。
- 打赏弹窗（`support-link.tsx`）：分为「爱发电」「微信打赏」两个 tab；爱发电外链保留；微信打赏 tab 展示 `public/support/wechat-qr.jpg`（Oozora 的微信支付打赏收款码，宽 720 压缩）与「微信扫一扫即可打赏，无需添加好友」说明，并提示打赏后私信/邮件告知站点账号以开通充值用户标识；底部说明支持后获得 👑 充值用户标识与更高 AI 额度，创始版用户仅限最早注册的少量用户、不支持通过打赏获得。不在站内收集或保存任何转账记录，也不需要用户发送转账截图。
- 首页（`src/app/(site)/page.tsx`）：底部新增弱化的 `data-support-wall` 区域，展示可见打赏者头像、显示名、徽章与留言（留言为空则不显示），以及固定说明「谢谢这些牌友的支持，让 Hayato 得以持续在线。」；通过 `revalidatePath('/')` 在后台修改后刷新。
- 后台「打赏墙」标签页（`AdminSupporters`）：列表、新增/编辑弹窗表单（显示名、头像 URL/上传、留言、徽章、金额说明、排序、是否展示）、显示/隐藏切换、删除；头像上传走 `POST /api/admin/supporters/upload`（`sharp` 压成 240×240 JPEG，存 `data/uploads/supporters/`，由 `GET /api/supporters/avatar/[name]` 提供，扁平文件名正则防路径穿越，`Cache-Control: immutable`）。
- 公开接口 `GET /api/supporters` 返回 `is_visible=1` 的打赏者；后台接口 `/api/admin/supporters`（GET/POST/PATCH/DELETE）与上传接口均走 `requireAdminApi()`；`normalizeAvatarUrl()` 仅允许 `/supporters/`、`/api/supporters/avatar/` 或 `http(s)://`，拒绝其它协议。
- 存储位置：初始头像随仓库放 `public/supporters/`；后台上传头像写 `data/uploads/supporters/`（`.gitignore` 已忽略 `/data/uploads/`，部署时需保留该目录权限）。

## 边界与错误处理
- 用户等级/创始版仅管理员可改，普通用户无法自行提权；`set_tier` 只接受 `normal | vip`，其它返回 400。
- 打赏墙显示名必填（30 字符内）、留言 120 字内、徽章 20 字内；无头像是允许的（前台回退首字母/默认样式由现有组件处理）。
- 微信收款码是静态图片，修改时替换 `public/support/wechat-qr.jpg` 即可；不在文档/日志记录任何收款账户敏感信息。
- 后台删除打赏者不可恢复（需先备份数据库或重新录入）。

## 验收标准
- 管理员能将用户设为充值 / 创始版并取消；用户管理可按等级筛选；顶栏与 `/me` 显示对应徽章。
- 打赏弹窗可在爱发电与微信收款码间切换，微信收款码可正常显示。
- 首页底部展示两位初始打赏者；后台新增一条可见打赏者后首页出现，隐藏/删除后消失；上传头像后可正常加载。
- 迁移老库后既有用户默认 `tier=normal`、`is_founder=0`，原数据不丢失。

## 测试与验证
- `tests/users.test.ts`：新增「用户等级与创始版」用例（设置 vip、创始版、取消、非法等级报错）。
- `tests/supporters.test.ts`：默认两位打赏人、可见性过滤、后台新增/隐藏/编辑/删除、头像 URL 协议校验。
- `tests/migrations.test.ts`：`v1_03` 应用、`users.tier/is_founder` 列、`supporters` 表与初始记录。
- 本地：`npm run typecheck`、`npm test`、`npm run build` 通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 新增用户等级/创始版字段与后台设置、徽章展示；打赏弹窗新增微信收款码；新增打赏墙首页展示与后台上传/管理 | 单测 / 类型检查 / 构建 |
| 2026-12-28 | v1.2 | feat/v1.2-ai-tiers-tags-support | 后台用户编辑与空间编辑改为弹窗（空间开关改为弹窗内编辑后统一保存），列表仅保留摘要与编辑入口 | 类型检查 / 单测 / E2E / 浏览器实测 |
| 2026-12-28 | v1.2 | 343a423 | 后台打赏墙新增/编辑改为弹窗（锁定滚动、Esc/遮罩关闭）；初始两位打赏人名称按当前基准数据固化为大师兄 / 多变 | 类型检查 / 单测 / E2E |
| 2026-12-28 | v1.2 | 4ee9673 | 后台用户管理新增修改手机号（`set_phone`，校验格式与唯一性）与删除用户（`DELETE /api/admin/users/[id]`，事务清理关联数据并保护内置管理员/当前账号/有牌局的个人牌集） | 类型检查 / 单测 / E2E |
| 2026-12-28 | v1.2 | c7f9172 | 微信打赏收款码替换为 Oozora 微信支付收款码（不再称微信转账、不再需转账截图）；充值用户徽章与个人中心展示皇冠图标；打赏权益文案改为充值用户标识，明确创始版仅限早期注册用户 | 类型检查 / E2E / 浏览器实测 |
| 2026-12-31 | v1.3 | feat/ux-analytics-icp | 用户可见文案「赞赏」统一改为「打赏」（打赏墙/打赏者/打赏方式/打赏牌友）；存量徽章由迁移 v1_05 同步 | 单测/类型检查/E2E |
