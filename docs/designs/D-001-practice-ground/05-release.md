---
id: PD-001-05
title: D-001 · 05 发布与部署（访问控制 · 阶段门槛 · 迁移 · 回滚 · 观察指标）
status: accepted
parent: D-001
created: 2026-12-31
last_updated: 2026-12-31
---

# D-001 · 05 发布与部署（访问控制 · 阶段门槛 · 迁移 · 回滚 · 观察指标）

> 所属需求包：`D-001-practice-ground`（索引见 `README.md`）。本文件管「怎么安全上线与灰度」；访问控制与白名单以本文件 §1 为准。

## 1. 访问控制与灰度（白名单）

统一由服务端判定 `canUsePractice(viewer)`（页面 / API 同一套，禁止只在导航隐藏），配置存 `settings` key `practice_access`（JSON，缺省值兜底）：

```json
{ "requireLogin": false, "allow": "admins", "userIds": [] }
```

- `allow` 三档：
  - `admins`：仅站点管理员可用（**默认，即上线首个状态**）；
  - `whitelist`：管理员 + `userIds` 名单内的用户可用（灰度阶段）；
  - `all`：所有人可用（正式放开）；此时若 `requireLogin=true`，未登录用户仍须先登录（跳转 `/login`）。
- 管理员始终可用，不依赖名单；名单在后台「站点设置 → 练习场」维护（按用户名搜索添加/移除），页面展示当前策略状态。
- 未命中策略：页面返回 403 友好页（文案「练习场暂未开放」）；API 返回 403 JSON；不返回白名单名单，不泄露其他用户信息。
- 白名单校验顺序：先 `allow`（是否在准入范围）→ 再 `requireLogin`（是否必须登录）→ 再具体接口权限（体系所有者 / 个人牌集 / pending 只读）。
- 灰度操作：管理员先以自己账号验收 → 后台把用户逐个加入 `whitelist` → 观察无问题后切 `all`；策略切换即时生效，无需重启。
- 注意：游客模式（`requireLogin=false` 且 `allow=all`）下未登录可练，但不能保存为牌局、不能建体系；游客记录仅 IndexedDB。


## 2. 发布与部署

> 本节与 `../../operations/deployment.md` 的通用流程配套；这里只写练习场需求的特有项。阶段划分与范围见 `01-requirements.md` §3。

### 2.1 阶段与门槛

| 阶段 | 内容 | 上线门槛（全部通过才推进） |
| --- | --- | --- |
| 1 | 发牌器 + 无对手 2/1GF 完整规则森林 + 推理链/Alert/推断面板 + 双明手提示与复盘 + 游客本地记录 / 登录落库 / 保存为牌局 + 登录开关 + 访问白名单 | 2/1GF 黄金集全过（未命中 0、冲突 0）+ 语料门禁过 + 单元/属性/变异测试 + `analyze-systems --smt` 无 error + stg 完整 E2E + smoke |
| 2 | 简单精确 + 有敌手模式 + 双明手对比 + 推理链回放 + LLM 第一批（解释润色 / 自然语言发牌 / 未命中诊断） | 两套体系黄金集与门禁、`bench:bridgebidder` 不劣于公开基线、有敌手 E2E、LLM 关闭时全功能可用 |
| 3 | 可视化体系编辑器 + 用户体系（复制/公开/私有/版本快照）+ 管理员编辑预置体系 + Z3 分析接入编辑器 + 公开体系浏览与复制 | 编辑器校验/E2E、权限正反路径、`--smt --fail-on error` 通过、`bench:bridgebidder` 配对显著优于基线 |
| 4 | 资料索引模块 | 页面与链接检查 |
| 后续 | 候选推演、打牌与完整复盘、错题本/弱项统计、LLM 教学问答 | 另立设计迭代 |

### 2.2 本需求特有部署注意

- **迁移**：`db/migrations/v2_01_practice.sql`（`practice_sessions`、`bidding_systems`、`bidding_system_versions`、`tags` 预置「练习场」、`settings` 默认 key `practice_require_login` / `practice_access` / `practice_llm_enabled`；`practice_engine_config` 缺省不写入=用内置默认。列与快照约定以 `03-detailed/P01-data-model.md` 为准）。迁移前按运维手册备份库；验证「新库直接建」与「旧库副本升级」两条路径，并核对表结构与种子数据。
- **默认值即安全开关**：部署后 `practice_access` 缺省等于 `{"requireLogin": false, "allow": "admins", "userIds": []}`，即上线后只有管理员能用；`practice_require_login` 缺省 `'0'`。不要因环境变量缺失而默认放开。
- **依赖**：阶段 3 起服务端需要 `z3-solver@5.5.0`（`serverExternalPackages`，不进浏览器）。部署时确认服务器 `node_modules` 已含该包；`npm ci` 后检查 `node -e "require.resolve('z3-solver')"`。
- **静态资源 / 运行目录**：沿用 `chown -R www:www .next public data`（若新增目录一并处理）。
- **环境变量**：练习场不新增必需的环境变量；LLM 层（阶段 2 起）复用现有 AI Key / 额度配置，默认关闭。

### 2.3 发布顺序（沿用站点固定流程）

1. 代码、测试、文档、changelog 提交到需求分支 → 推送分支。
2. 部署 stg（含迁移前备份 stg 库）→ 在 stg 跑：typecheck、单测、属性/变异测试、黄金集与语料门禁、`analyze-systems --smt`、完整 E2E、smoke、迁移双路径验证。
3. **阶段 1 首发只停在 stg**：全部测试通过并人工验收后，才合并 `main`、备份 prod 库、部署 prod。
4. prod 部署后跑 smoke 与关键 E2E；确认 `practice_access` 仍为默认 `admins`。
5. 灰度：管理员自测 → 后台把用户逐个加入 `whitelist` → 观察无异常后再评估切 `all`（是否配合 `requireLogin=true` 再定）。
6. 记录 `../../releases/vX.md`（提交区间、数据结构变化、备份、验证结果、开关默认值）。

### 2.4 回滚与故障处置

| 情况 | 处置 |
| --- | --- |
| 页面/接口异常 | 先关访问：后台把 `practice_access.allow` 置回 `admins`（即时生效，无需重启）；必要时 revert 提交并重新部署 |
| 迁移导致问题 | 用迁移前备份恢复 `data/` 下 SQLite 文件，回退代码后重启；新增表为独立表，不修改既有表结构，回滚风险低 |
| 引擎/体系数据错误 | 预置体系在仓库中版本化，回退提交即回退体系；用户体系与练习记录不受影响 |
| Z3 分析异常 | 服务端自动降级为采样并返回 `degraded`，不影响练习主流程；必要时在接口层关闭 `smt` |
| LLM 异常（阶段 2 起） | 关闭 LLM 开关即回规则结果；不阻断叫牌与练习 |

### 2.5 观察指标（灰度期）

- 练习场访问量、叫牌步数、no-match / conflict 出现次数（应为 0，出现即缺陷）；
- 保存为牌局次数与失败次数；练习记录落库失败率；
- 白名单 403 次数（判断是否误拦）；
- 阶段 3 起：体系分析请求耗时、Z3 超时率（`stats.timeout / stats.queries`）。

## 3. 变更记录

| 日期 | 变更 | 依据 |
| --- | --- | --- |
| 2026-12-31 | 从 D-001 拆出发布与部署章节（阶段门槛、迁移、默认开关、发布顺序、回滚、观察指标）；访问控制与灰度原样迁入 §1 | docs 组织优化 |
