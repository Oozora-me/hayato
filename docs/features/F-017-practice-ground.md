---
id: F-017
title: 桥牌练习场（阶段 1 进行中）
status: draft
introduced: unreleased
last_updated: 2026-12-31
code:
  - packages/bridge-core
  - packages/bridge-constraints
  - packages/bridge-deal
  - packages/bridge-system
  - packages/bridge-engine
  - packages/bridge-solver
  - packages/bridge-bench
  - src/lib/server/practice
  - src/app/api/practice
  - src/app/api/systems
  - src/components/practice
  - src/app/(site)/practice
  - src/app/(site)/systems
  - db/migrations/v2_01_practice.sql
tests:
  - packages/*/tests
  - tests/practice-server.test.ts
related_decisions: [D-001]
---

# F-017 桥牌练习场

> 需求与设计：`docs/designs/D-001-practice-ground/`（D-001）。

## 背景
按 D-001 建设练习场：约束发牌 → 叫牌练习（无对手/有敌手）→ 叫牌结束可选择双明手 → 可选保存为牌局；核心能力做成独立 npm workspace 包，可复用、可测。

## 当前已落地（阶段 1 首批切片，2026-12-31）
- **领域包**（`packages/bridge-*`，均独立 typecheck/test）：
  - `bridge-core`：牌/叫牌/定约/计分/Rng；站点 `src/lib/core/{cards,auction,scoring,types}.ts` 已迁移为委托包装（保持旧导出兼容）。
  - `bridge-constraints`：Constraint 模型、validate/求值/软拟合/describe/negate/toNnf/simplify、Shape 匹配、Evaluator 注册表。
  - `bridge-deal`：DealSpec、predeal/fixedCards、拒绝采样、seed 复现、不可满足诊断、SamplerPort。
  - `bridge-system`：SystemDoc、pattern 编译/匹配/特异性、CallFacts/when、loadSystem/resolveContext/validateSystem、YAML/JSON、内置 2/1GF 起步规则集（开叫 / 一阶应叫 / 1NT 应叫含 Stayman、转移 / 简单争叫 / 限制性加叫 / 弱二 / 阻击；**完整体系清单待逐条确认后继续扩充**）。
  - `bridge-engine`：三层裁决（硬匹配/软拟合/fallback 占位）、候选与排除原因、派生 denies、establishes、Alert、explain 同源、AuctionSession（apply/autoCall/undoTo 重放/无对手自动 Pass）。
  - `bridge-solver`：DdTable 归一化、Node/Worker 适配、缓存与错误码。
  - `bridge-bench`：`validate-systems` 黄金集运行器与报告，内置 6 条冒烟样例（覆盖开叫/应叫/Alert/争叫/Stayman/限制性加叫）。
- **服务端**：`v2_01_practice.sql`（bidding_systems / bidding_system_versions / practice_sessions / practice 标签 / 默认设置）、访问白名单与登录开关（默认仅管理员）、体系 CRUD 与版本、练习记录 CRUD、幂等保存为牌局（个人牌集 + 练习场标签）。
- **接口**：`/api/practice/access`、`/api/practice/sessions`（+ `[id]`、`[id]/save-board`）、`/api/systems`、`/api/systems/[slug]`、`/api/admin/practice/settings`、`/api/admin/systems/[id]`。
- **页面**：`/practice`（设置/发牌/叫牌/Alert/推断面板/撤回/双明手/保存记录/保存牌局）、`/practice/records`、`/systems`、`/systems/[slug]`；导航新增「练习场」「体系」入口。

## 尚未完成（后续迭代，均已在 D-001 详设中定义）
- 2/1GF 完整规则清单逐条确认与规则森林扩全（当前为起步子集，未覆盖局面显式 fallback）；语料门禁 `corpus-gate` 与 `bench:bridgebidder` / `bench:redeal` / `tune-engine`。
- 模拟仲裁（当前配置项与 trace 类型已备，仲裁逻辑未接线）、阶段 2 精确体系 / 有敌手完善、LLM 层（`bridge-advice`）。
- 可视化体系编辑器、Z3 分析（`bridge-analysis`）、资料索引页、游客 IndexedDB 记录与记录回看详情页。
- E2E 自动化（练习场场景）、stg 部署与验收。

## 迭代记录
| 日期 | 内容 | 验证 |
| --- | --- | --- |
| 2026-12-31 | 首批切片：7 个 workspace 包、迁移、服务端与 API、练习台/体系/记录页 | `npm test` 162 通过；`workspace:test` 68 通过；`validate:systems` 6/6；`npm run typecheck`、`next build` 通过 |
