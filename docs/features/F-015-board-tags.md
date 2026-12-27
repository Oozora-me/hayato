---
id: F-015
title: 牌例标签（手动打标与 AI 自动打标预留）
status: released
introduced: v1.2
last_updated: 2026-12-28
code:
  - src/lib/server/tags.ts
  - src/app/api/tags/route.ts
  - src/app/api/boards/[id]/tags/route.ts
  - src/app/api/admin/tags/route.ts
  - src/components/board/board-info-panel.tsx
  - src/components/board/board-tags-modal.tsx
  - src/components/board/board-workbench.tsx
  - src/app/(site)/boards/[id]/page.tsx
  - src/components/library/local-collection-view.tsx
  - src/lib/client/local-store.ts
  - src/lib/core/tags.ts
  - src/components/admin/admin-tags.tsx
  - src/components/admin/admin-console.tsx
tests:
  - tests/tags.test.ts
  - tests/migrations.test.ts
related_decisions: []
---

# F-015 牌例标签（手动打标与 AI 自动打标预留）

## 背景与问题
好的牌例通常带有典型特征（无将后续进程、单套/多套牌叫牌、坐庄、首攻、防守等），只有给牌例打上标签，后续才能按主题筛选、整理教学牌例，并为 AI 自动打标打基础。需要先支持手动打标，并且不能让人人随意改动公共牌集的标签。

## 目标与非目标
- 目标：初始化一批桥牌典型标签；在牌局概览中展示与编辑标签；服务端按牌集编辑权限校验；本地牌库牌局也能打标（存浏览器）；后台可维护标签目录（新增、编辑、排序、删除）；数据表为后续 AI 自动打标预留来源字段（`source`）。
- 非目标：v1.2 不做 AI 自动打标、不做按标签筛选/检索页面。

## 数据模型（迁移 `v1_03_v1_2_ai_tiers_tags_support.sql`）
- `tags(id, slug UNIQUE, name, category, description, sort_order, created_at)`。
- `board_tags(board_id REFERENCES boards(id) ON DELETE CASCADE, tag_id REFERENCES tags(id) ON DELETE CASCADE, source TEXT DEFAULT 'manual', created_by REFERENCES users(id) ON DELETE SET NULL, created_at, PRIMARY KEY(board_id, tag_id))`；`source` 预留 `manual` / 后续 `ai`。
- 初始 6 个标签：`nt-continuation` 无将后续进程（叫牌）、`single-suit-bidding` 单套牌叫牌（叫牌）、`multi-suit-bidding` 多套牌叫牌（叫牌）、`declarer-play` 坐庄（做庄）、`opening-lead` 首攻（防守）、`defense` 防守（防守）。`src/lib/core/tags.ts` 保存同一份默认目录，供本地牌库离线兜底。

## 服务端与权限
- `src/lib/server/tags.ts`：`listTags()`、`getBoardTags(boardId)`、`setBoardTags(boardId, slugs, createdBy, source='manual')`。`setBoardTags()` 只覆盖/删除同 `source` 的记录（因此将来 AI 自动标签不会被手动保存覆盖），校验 slug 必须存在，否则抛出「不存在的标签」。
- `GET /api/tags`：公开返回全部标签目录（本地牌库使用）。
- `GET /api/boards/[id]/tags`：返回该牌局标签与全部可选标签。
- `PUT /api/boards/[id]/tags`：body `{ tags: string[] }`（zod 限制最多 30 个、单个 ≤64 字符）；必须登录且对牌局所属牌集有编辑权限（`canEditCollection()`：管理员、非个人牌集的空间 owner/editor、个人牌集本人），无权限 403、未登录 401；保存后 `revalidatePath('/boards/[id]')`。**权限只在服务端校验，不依赖前端隐藏。**
- 页面 `src/app/(site)/boards/[id]/page.tsx` 通过 `getCurrentUser()` + `canEditCollection()` 计算 `canEditTags`，并把 `initialBoardTags`、`tagOptions` 传入 `BoardWorkbench`。
- 后台标签维护（2026-12-28 补充）：`src/lib/server/tags.ts` 新增 `listAdminTags()`（含 `usageCount`）、`createTag()`、`updateTag()`、`deleteTag()`；`GET/POST/PATCH/DELETE /api/admin/tags`（`requireAdminApi`，DELETE 通过 `?id=`）。校验规则：slug 仅小写字母/数字/连字符且 ≤48、创建后不可修改（避免影响本地牌库按 slug 存储的标签）；名称必填 ≤24；分类默认「通用」、≤20；说明 ≤120；排序 0–9999。已被 `board_tags` 使用的标签禁止删除（返回已被 N 副牌使用），未使用才可删除；后台修改名称/分类/说明/排序后，牌局与本地牌库下次读取即生效（本地牌库在进入时拉取 `/api/tags`）。

## 界面
- 牌局工作台顶部工具条（`BoardWorkbench`）新增「打标签 / 标签 N」按钮（`data-board-tags-button`）：有编辑权限时点击打开打标弹窗；无编辑权限时点击切到「概览」查看已有标签。
- 打标弹窗（`BoardTagsEditorModal`，`board-tags-modal.tsx`，`data-board-tags-modal`）：按分类（叫牌 / 做庄 / 防守）分组列出可选标签，点击切换选中（`aria-pressed`，`title` 为标签说明），底部显示「已选 N 个标签」与取消/保存；支持 Esc / 遮罩关闭（保存中不关闭），打开时锁定底层滚动；保存成功后 Toast「标签已保存」。`BoardWorkbench` 持有 `tagModalOpen` 状态，顶部「打标签」按钮与概览中的「编辑标签」打开同一个弹窗。
- 牌局工作台「概览」标签页（`BoardInfoPanel`）的「牌例标签」区块改为只读展示：已选标签以胶囊展示，未打标时显示提示；有权限时显示「编辑标签」（`data-board-tags-edit`）回调 `onEditTags` 打开弹窗。`BoardInfoPanel` 不再维护标签编辑状态。
- `BoardWorkbench` 持有当前牌局标签状态；服务端模式保存调用 `PUT /api/boards/[id]/tags`，本地模式通过 `onSaveTags` 回调交给 `LocalCollectionView`。
- 本地牌库：`LocalBoard` 增 `tags?: string[]`，新增 `updateLocalBoardTags()` 写 IndexedDB；编辑 PBN（`updateLocalBoard()`）时保留原 `tags` 字段。`LocalCollectionView` 加载 `/api/tags`（失败回退默认目录）并传入标签编辑能力，本地牌局始终可编辑标签。
- 后台「牌例标签」页（`AdminTags`，`admin-console.tsx` 新增 `tags` tab）：列表展示每个标签的 slug、名称、分类、说明、排序与已用于多少副牌；「新建标签」「编辑」均打开弹窗（`data-admin-tag-modal`，支持 Esc / 遮罩关闭，保存中不关闭），新建填 slug + 名称 + 分类 + 说明 + 排序，编辑时 slug 禁用不可改；「删除」未使用标签（`usageCount > 0` 时按钮禁用并提示已被 N 副牌使用），报错与成功提示在页内展示。
- 本次不提供牌局列表按标签筛选；后续在检索/牌集展示中接入 `board_tags` 即可。

## 边界与错误处理
- 重复 slug 自动去重；空数组表示清空该来源的全部标签（手动清空只删 `source='manual'`，不影响已是 `ai` 来源的同牌标签）。
- 同一 `(board_id, tag_id)` 若已有 `ai` 来源记录，手动勾选后 `ON CONFLICT ... DO UPDATE` 会将其升级为 `manual` 并记录操作人。
- 牌局或牌集不存在分别返回 404；未登录 401；无编辑权限 403；未知标签 400。
- 标签目录与初始数据只通过 `db/migrations/` 维护，不在运行时建表。

## 验收标准
- 迁移后 6 个默认标签存在；牌局概览能看到并保存标签，刷新后保持。
- 匿名用户/只读用户看不到编辑入口，直接调用 PUT 返回 401/403；空间 editor、个人牌集本人、管理员可以保存。
- 本地牌库牌局可打标、刷新后保留，编辑 PBN 不丢失标签。
- 不存在标签的请求被拒绝；手动保存不会删除未来 AI 自动标签。

## 测试与验证
- `tests/tags.test.ts`：默认标签顺序、保存/覆盖手动标签、保留 auto 来源、清空手动标签保留 auto、拒绝未知标签；后台新增/修改/排序/删除、非法标识/重复标识/空名称、已被使用标签拒绝删除并返回使用次数。
- `tests/migrations.test.ts`：`v1_03` 建表与 6 个初始标签。
- 浏览器实测：管理员在牌局页点击顶部「打标签」打开弹窗（列出 6 个初始标签），Esc 可关闭；概览面板「编辑标签」打开同一弹窗；后台「牌例标签」通过弹窗新建、编辑（slug 禁用）并删除临时标签成功。
- 本地：`npm run typecheck`、`npm test`（20 文件 / 144 例）通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 新增 tags / board_tags 迁移与默认标签、标签服务与接口、概览打标 UI、本地牌局标签存储 | 单测 / 类型检查 / 构建 |
| 2026-12-28 | v1.2 | feat/v1.2-ai-tiers-tags-support | 后台新增「牌例标签」维护页；牌局顶部工具条新增「打标签」入口；后台标签新建/编辑与牌局打标统一改为弹窗（`BoardTagsEditorModal` / `AdminTags` 弹窗） | 单测 / 类型检查 / E2E / 浏览器实测 |
