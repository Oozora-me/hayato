---
id: F-007
title: 空间与牌集
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/app/(site)/spaces/page.tsx
  - src/app/(site)/spaces/[slug]/page.tsx
  - src/lib/server/queries.ts
  - src/lib/server/db.ts
  - src/lib/server/importer.ts
  - src/components/admin/admin-console.tsx
tests:
  - tests/spaces.test.ts
  - tests-e2e/site.test.mjs
  - tests-e2e/admin.test.mjs
related_decisions: []
---

# F-007 空间与牌集

## 背景与问题
赛事、教学与社群牌局需要分级组织；未来引入账号后需要按空间给成员授权与开设个人牌集。

## 目标与非目标
- 目标：`spaces → collections → stages → rounds → boards` 两级内容组织；内置三个默认公开空间；后台建/改牌集可选择所属空间；提供 `/spaces` 与 `/spaces/[slug]` 浏览入口；为后续成员权限与个人牌集留好字段。
- 非目标（v0）：暂无前台成员权限、用户注册、个人牌集（见 F-011）。

## 实现说明
- **数据**：`spaces` 表（slug UNIQUE、title、subtitle、description、is_public、sort_order）；`collections.space_id` 外键 + 索引。默认空间：`pro-events` 专业赛事空间、`oozora` Oozora空间、`hegong` 合工之家空间（合肥工人文化宫，不是合肥工业大学）。
- **迁移**：`ensureColumn` 增量加列；旧数据 `space_id IS NULL` 回填（`jingkai-%`→hegong，`default/uploads` 及 `kind IN (set, teaching)`→oozora，其余→pro-events），幂等且不覆盖后台修改；合工之家旧文案仅当仍是旧默认值时才修正。
- **查询**：`listSpaces`（统计公开牌集/牌局，支持 includePrivate）、`getSpaceBySlug`、`listCollections({spaceId})`；`DEFAULT_SPACES` 种子幂等。
- **页面**：`/spaces` 卡片列表（图标/色调/统计/进入空间）；`/spaces/[slug]` 展示空间信息并复用 `EventsFilter`；后台牌集表单 `<SelectField>` 选空间，列表显示所属空间；后台「牌集管理」顶部提供「按空间筛选」下拉（全部空间 / 各空间），筛选后计数与列表联动，新建牌集默认归属当前筛选空间。
- **导航与空态**：顶栏增加「空间」；`/events/default` 空牌集显示空状态而非 404（私密且有牌局的牌集仍 404）。

## 边界与错误处理
- 空间不存在或非公开 → 404；空空间展示引导文案。
- 删除/转移空间时 `collections.space_id` 可空，查询按默认/未归属处理；后台创建时校验空间存在。

## 验收标准
- 首页/`/spaces`/详情可浏览内置空间与其牌集；后台可把牌集改到任意空间并即时生效。
- 旧数据库升级后所有牌集均有归属；重复启动/迁移幂等。
- 注册模型可扩展到 `space_members` 与个人牌集（见 F-011 设计）。

## 测试与验证
`tests/spaces.test.ts`（默认空间/回填/归属/连通）、`tests-e2e/site.test.mjs`（空间页）、`tests-e2e/admin.test.mjs`（后台空间下拉）；线上冒烟检查 `/spaces`、`/spaces/pro-events`。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-25 | v0 | c1feca4 | 空间表/页面/后台归属/旧数据回填 | 单测/E2E/冒烟 |
| 2026-12-25 | v0 | 1b3af1c | 修正合工之家为合肥工人文化宫，精简空间页文案 | 单测/冒烟 |
| 2026-12-28 | v1.2 | 343a423 | 后台牌集管理新增按空间筛选 | 类型检查/E2E |
