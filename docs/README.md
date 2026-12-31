# Hayato 文档体系

本目录是 Hayato 的系统说明与迭代溯源中心。所有功能、架构、部署与重要决策都必须在这里留痕；面向用户的更新摘要仍维护在 `src/lib/changelog.ts`，两者互相引用。

## 文档地图

| 目录 / 文件 | 用途 |
| --- | --- |
| `architecture.md` | 当前系统架构与技术方案（as-is）：模块、数据模型、权限、接口、机制、部署与风险 |
| `designs/D-xxx-slug/` | **需求包**：一个中大型需求一个目录，按阶段编号组织（`README.md` 索引、`01-requirements`、`02-architecture`、`03-detailed/`、`04-testing`、`05-release`），草案 → 确认 → 实现 → 发布都在包内留痕 |
| `designs/D-xxx-slug.md` | 小需求（单点改动、无需分阶段）可用单文件设计，格式见 `templates/design.md` |
| `features/F-xxx-*.md` | 功能介绍与验收口径；每项能力一份，长期维护 |
| `releases/vX.md` | 每个版本的变更范围、数据库变化、验证记录、提交区间 |
| `adr/ADR-xxxx-*.md` | 架构与产品关键取舍（为什么这样做） |
| `operations/deployment.md` | 部署（stg→prod）、分支流程、SQL 迁移、备份、冒烟 / E2E、回滚、线上环境信息 |
| `../db/migrations/` | 版本化 SQL 迁移文件（唯一 Schema 来源，见 AGENTS.md） |
| `postmortems/YYYY-MM-DD-*.md` | 线上问题复盘与防回归措施 |
| `templates/` | 新增文档使用的模板 |

## 当前功能索引

| ID | 功能 | 状态 | 文档 |
| --- | --- | --- | --- |
| F-001 | 核心牌谱引擎（PBN/叫牌/计分/牌局模型） | released | `features/F-001-core-engine.md` |
| F-002 | 牌局工作台与投屏演示 | released | `features/F-002-workbench-present.md` |
| F-003 | 双明手分析、候选牌与假设定约 | released | `features/F-003-double-dummy.md` |
| F-004 | 牌局编辑器 | released | `features/F-004-editor.md` |
| F-005 | 本地牌库与截图识别导入 | released | `features/F-005-library-vision.md` |
| F-006 | AI 牌局助教与引导视频 | released | `features/F-006-ai-tutorial.md` |
| F-007 | 空间与牌集 | released | `features/F-007-spaces-collections.md` |
| F-008 | 管理后台、访问统计与反馈 | released | `features/F-008-admin-analytics-feedback.md` |
| F-009 | 发布体验、主题与移动端大字适配 | released | `features/F-009-release-ux-accessibility.md` |
| F-010 | 数据存储、备份与部署运维 | released | `features/F-010-ops-backup.md` |
| F-011 | 用户体系与空间权限 | released | `features/F-011-user-system.md` |
| F-012 | 管理后台服务器资源状态 | released | `features/F-012-system-monitor.md` |
| F-013 | AI 多 Key、模型权限与每日额度 | released | `features/F-013-ai-quota-keys.md` |
| F-014 | 用户等级、创始版与打赏墙 | released | `features/F-014-supporters-tiers-founders.md` |
| F-015 | 牌例标签（手动打标与 AI 自动打标预留） | released | `features/F-015-board-tags.md` |
| F-016 | 备案号页脚（oozora.top 全域） | released | `features/F-016-icp-filing-footer.md` |
| F-017 | 桥牌练习场（阶段 1 进行中） | draft | `features/F-017-practice-ground.md` |

架构决策：`adr/ADR-0001-sqlite-single-node.md`、`adr/ADR-0002-auth.md`、`adr/ADR-0003-docs-traceability.md`、`adr/ADR-0004-staging-branch-sql-migrations.md`、`adr/ADR-0005-ai-multi-key-quota.md`。

## 设计文档索引

| ID | 设计 | 状态 | 文档 |
| --- | --- | --- | --- |
| D-001 | 桥牌练习场（发牌 · 叫牌 · 体系 · 资料索引） | accepted | `designs/D-001-practice-ground/`（目录包） |

D-001 需求包（`designs/D-001-practice-ground/`）内部结构：
- `README.md` — 包索引、状态、阅读顺序
- `01-requirements.md` — 需求分析（背景、决策、范围与阶段、风险、变更记录）
- `02-architecture.md` — 架构与系统设计（总体架构、子系统、数据与接口、包拆分、对标、LLM 层）
- `03-detailed/` — 实现级详细设计（13 份，均已写）：`00-packages.md`（workspace 包与公共 API）、`L01-core.md`、`L02-constraints.md`、`L03-deal.md`、`L04-system.md`、`L05-engine.md`、`L06-solver.md`、`L07-advice.md`、`L08-analysis.md`（含 Z3）、`L09-play.md`（后续阶段）；数据与接口：`P01-data-model.md`、`P02-api.md`、`P03-ui.md`、`P04-verification.md`
- `04-testing.md` — 测试与验证设计、验收标准
- `05-release.md` — 访问控制与灰度、发布部署、回滚与观察指标
发布记录：`releases/v0.md`、`releases/v1.md`、`releases/v1.1.md`、`releases/v1.2.md`、`releases/v1.3.md`。复盘：`postmortems/2026-12-25-font-fit-feedback-loop.md`。运维：`operations/deployment.md`。

## 标准文档格式

所有 `features/` 文档使用统一头信息：

```yaml
---
id: F-001
title: 功能名称
status: released        # draft | accepted | released | deprecated
introduced: v0
last_updated: YYYY-MM-DD
code: []                # 主要源码路径
tests: []               # 对应测试路径
related_decisions: []   # 关联 ADR
---
```

正文固定包含：背景与问题、目标与非目标、用户场景、实现说明（数据/接口/权限）、边界与错误处理、验收标准、测试与验证、迭代记录。

迭代记录只追加不覆盖，至少写清：日期、版本、提交、变更摘要、验证结论。

## 维护流程（必须遵守）

1. **文档跟着需求走**：中大型需求（跨模块 / 多阶段 / 需要实现级详细设计）建**需求包** `designs/D-xxx-slug/`，按 `01-requirements`（需求分析）→ `02-architecture`（架构与系统设计）→ `03-detailed/`（详细设计）→ `04-testing`（测试与验证）→ `05-release`（部署与发布）组织，`README.md` 做索引；小需求可用单文件 `designs/D-xxx-slug.md`（模板 `templates/design.md`）。动手前落草稿（`draft`），确认后改 `accepted`；涉及跨项目取舍补 `adr/`；落地后拆 `features/F-xxx` 并在需求包与 feature 双向链接。全局现状（as-is）只在 `architecture.md` 维护，需求包里的架构设计写「这个需求怎么改」，不改写全局基线。
2. **实现时同步更新**：README、接口、数据表或行为有变化时，同步更新对应 feature 与 `architecture.md`。
3. **发布前写版本记录**：在 `releases/vX.md` 记录提交、数据结构变化、备份、验证结果；`src/lib/changelog.ts` 面向用户文案与本处保持一致。
4. **线上问题必须复盘**：影响用户的问题写 `postmortems/`，结论回写 feature 的边界或 ADR。
5. **文档与代码同提交**：一次迭代的代码、测试、文档放在同一提交或同一 PR 中，禁止事后只补代码不补文档。

## 版本命名

- 面向用户的版本号以 `src/lib/changelog.ts` 的 `CURRENT_VERSION` 为准（当前 `v1.3`）。
- 文档中的版本与发布记录保持一致；尚未发布的设计稿在需求包 / `features/` 中标记 `draft`，不写进发布记录。
