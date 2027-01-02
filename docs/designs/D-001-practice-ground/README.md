---
id: D-001
title: 桥牌练习场（发牌 · 叫牌引擎 · 体系规则森林 · 资料索引）
status: accepted
created: 2026-12-31
last_updated: 2027-01-01
related_features: []      # 实现时拆为 F-017 起，回填于此
related_decisions: []     # 跨项目 ADR 有待补
---

# D-001 桥牌练习场 —— 需求包

> 一个中大型需求 = 一个需求包目录。从需求到部署都在本目录内，按编号阅读；状态 `accepted`，阶段 1 实现进行中（`feat/practice`，未部署）。

## 文档地图

| 文档 | 管什么（唯一真源） | 状态 |
| --- | --- | --- |
| `01-requirements.md` | **需求分析**：背景、已确认决策 D1–D41、范围与阶段、风险、待确认（当前无未决）、决策记录 | 已定稿 |
| `02-architecture.md` | **架构与系统设计**：总体架构、各子系统方案（发牌 / 体系模型 / 引擎 / 练习台 / 记录 / 资料 / 包拆分 / 对标 / LLM 层）、数据模型与页面接口草案、复用现有能力 | 已定稿 |
| `03-detailed/` | **实现级详细设计**（14 份，均已写）：`00-packages.md` + `L01`–`L09`（各 npm workspace 包）+ `P01`–`P04`（数据模型 / 接口 / UI / 验证工具） | 已定稿（draft 状态，实现时同步更新） |
| `04-testing.md` | **测试与验证**：验证分层（单测/黄金集/语料门禁/属性/变异/差分/E2E/基准）、Z3 精确分析与形式化边界、验收标准 | 已定稿 |
| `05-release.md` | **发布与部署**：访问控制与白名单灰度、各阶段上线门槛、迁移与默认开关、发布顺序、回滚、观察指标 | 已定稿 |
| `04-testing-report.md` | 实测记录：每轮实际命令、结果、缺口（§1–§11） | 持续更新 |
| `06-diff-report.md` | 与 BridgeBidder / Redeal 的差异报告（实测口径、能力矩阵） | 持续更新 |
| `07-rule-coverage-plan.md` | 规则覆盖方法论：缺口归因数据 → 状态模型 v2 / 家族模板 / 门禁 | 进行中 |
| `08-v2-refactor-design.md` | 下一轮大重整设计（Step 0 止血 + M1 + M2）：facts v2、state v2、action DSL、裁决降级、自动黄金、gate、执行顺序 | 已定稿（待执行） |
| `09-test-traceability.md` | 需求 D1–D41 ↔ 测试映射审计 + TDD 先行清单 | 持续更新 |
| `10-capability-baseline.md` | 能力基线：BridgeBidder 32 项 / Redeal 18 项 → 我们怎么做 / 现状 / 差距 / 里程碑（数据源 `capability-inventory.json`，自检 `npm run check:inventory`） | 已核实（2027-01-01） |
| `11-rule-forest-verification.md` | 规则森林的形式化验证手段：静态合法性 → 规则级 Z3（冲突/死规则/gap 反例）→ 状态级座位场景/自动机 → 单元格穷举 → 运行时/fuzz → 有界模型检查；与已发生缺陷的对应 | 已定稿（待实现） |
| `baselines/baseline-v21.json` / `baseline-v22.json` | 实测基线快照（v21 Step 0 前；v22 Step 0 后：BB 仍 298/557=53.5%、自对弈 fallback 51.1%、degraded 20→18、非法 0/冲突 0） | 已采集 |
| `16-bench-report.md` | v34 发牌与叫牌测试集汇总，以及和 Redeal、BridgeBidder 的对照结论 | 2027-01-02 实测 |
| `17-capability-brief.md` | 给同事看的能力、测试牌集和对照结论 | 2027-01-02 |
| `18-deal-capability.md` | 发牌能力、Redeal 对照和复现命令 | 2027-01-02 |
| `19-bid-capability.md` | 叫牌能力、BridgeBidder 对照、约定叫现状和复现命令 | 2027-01-02 |

**阅读顺序**：`01 → 02 → 03 → 04 → 05`；执行/验收看 `08 → 09 → 10`。只看结论：`01` 决策表 + `04` §3 验收标准 + `10` §0/§6。

## 当前状态（2027-01-01）

- 需求与方案：完成（`accepted`），无待确认项。
- 详细设计：14 份全部完成（`03-detailed/`）。
- 代码：阶段 1 进行中（`feat/practice`，未提交/未部署）：7 个 workspace 包、迁移/服务端/API、练习台/体系库/记录页、2/1GF v21（173 主状态 + 6 共享 / 876 规则 / 13 约定叫）；`workspace:test` 81、`npm test` 171、`validate:systems` 6/6。
- P0 止血（Step 0 已完成，见 `08` §0.1/`04-testing-report` §12）：6+2 条非法规则、引擎合法性过滤与 autoCall 校验、同优先级冲突、多分支守卫（原“敌我混淆”已纠正为多分支缺 `partner_last_call` 守卫）、`preferBalanced` 死配置；300 副 fuzz 非法 0/冲突 0。**仍未关闭**：57 条约定关闭无替代、黄金覆盖 18/876、BB 53.5%、Z3/gap-gate（M1/M2）。
- 下一步：按 `08` §9 先写失败测试 → Step 0 止血 → M1 → M2；进度与缺口以 `10-capability-baseline.md` 为准。
- 相关：全局现状见 `../../architecture.md`；跨项目架构决策写 `../../adr/`；发布后写 `../../releases/vX.md`。

## 变更记录

| 日期 | 变更 | 说明 |
| --- | --- | --- |
| 2026-12-31 | 从单文件 `D-001-practice-ground.md` 拆为需求包目录（01 需求 / 02 架构 / 03 详设 / 04 测试 / 05 发布），详设从 `designs/practice/` 迁入 `03-detailed/` | docs 组织优化 |
| 2026-12-31 | 补齐全部详细设计：`L01/L03/L04/L06/L07/L09` 与 `P01–P04`；统一牌张编码（花色在前）、局况取值（None/NS/EW/All）、`shapeOf`、核心/体系/求解器公共 API；`P01` 以 `bidding_system_versions` 代替 session 内嵌体系快照 | 详细设计补齐 |
| 2027-01-01 | 新增 06–10、baselines、capability-inventory；README 更新为“阶段 1 进行中”并补索引 | 能力基线/审阅复核/下一轮设计 |


## 2027-01-01 进展（M1 完成 / M2 落地 v23）
- 新增：`baselines/baseline-v23.json`、`gap-gate.json`、`packages/bridge-bench/src/formal.ts`（L1 Z3）、`packages/bridge-system/scripts/build-2-1gf.ts`（生成器）。
- 数字：BB 374/557 = 67.1%（+13.8pp，fallback 2.0%）；全约定 382/557 = 68.6%；自对弈 fallback 2.6%（无状态 0）；黄金 6/6；errors 0；workspace 测试 132 + 站点 171 全绿；门禁 8/10（未达 BB passRate≥75、allConv≥78）。详见 `04-testing-report.md §13`。

## 2027-01-01 第二次收尾（4NT/语义推断/全流程 DD 对照）
- 修复 1NT-2C-2H-4NT（Blackwood/RKCB 识别、答叫、按约定将牌落位、4NT 不再被 Pass）；新增语义推断层（未定义叫品按 facts 推断并写入知识；UI 预校验显示推断说明）；修复用户手动叫牌知识不传播、逼局后缀无限叫高到 7NT。
- 新增全流程+双明手对照管线 `flow-eval` + 固定 16 副牌集 `golden/two-over-one-gf/flow-boards.json` + `baselines/flow-report-v23.json`（PAR 命中 1/16=6.3%，平均 5.69 IMP，大输 4 副）；文档 `12-flow-eval.md`。
- 最新数字：195 主状态/1038 规则/14 约定（9 开）；BB 374/557=67.1%，全约定 382/557=68.6%，fallback 2.0%；自对弈 fallback 2.6%、无状态 0；黄金 6/6；workspace 144 + 站点 171 全绿；门禁 8/10（BB/全约定通过率仍低于 75/78 目标）。


## 2027-01-01 第三批（用户 13 项反馈，v24）
- **引擎/体系**：修复 Pass 预校验占位、2C 强开叫 4NT→5C→6S→N 6NT 乱叫（用户决策 sideState、问叫生命周期、gen_gf 4NT 关键张）、1m-1M-1NT 续叫、负/重开叫加倍后续、对方加叫后争叫、1NT 争叫双高花冲突；Jacoby 2NT 默认启用并改描述；双路重询按开关。v24：197 主 +6 共享/1061 规则/14 约定（10 启用）。
- **UI**：发牌条件改类别→条件级联；练习场复用 `DdPanel` + 可点击格子进入 `PracticeAnalysis`（BridgeTable + 候选 DD 徽标）；推断改右侧抽屉；Alert 改琥珀角标；体系页加校验面板/学习模式/状态搜索；管理后台加练习场配置（访问范围/登录/白名单/LLM）；PAR 加读法说明。
- **测试**：flow 固定牌集 16→200 副 × 无对手/有敌手双场景（400 次，错误 0）：PAR 均 3.5%，平均 7.24/7.45 IMP；38 类牌型 ×100 副基准 3800/3800 生成、0 错误；workspace 测试 152、站点 171、E2E 8/8、smoke 20/20；BB 378/557=67.9%，自对弈 fallback 2.9%，门禁 8/10。
- **文档**：`12-flow-eval.md`、`13-bb-parity-analysis.md`、`14-deal-class-bench.md`、`04-testing-report.md §15`、`baselines/baseline-v24.json`、`baselines/flow-report-v24.json`、`baselines/deal-class-bench.json`。
- **未完成**：打牌实战 AI 尚未实现（当前仅双明手分析模式）；BB 超集仍差 151 例组合序列；全流程 PAR 仍低；仲裁未接入 UI。


## 2027-01-01 第四批（v25–v26，BB 四机制落地 + 交接）
- 引擎：负向推理改 skipped rules `requires` 取反；代码级自然 fallback（`fallbacks.ts`，删除 `gen_any`）；叫牌一致采样 `sampleConsistentDeals`/`createAuctionConsistentSampler`；真实 DDS + 采样仲裁集成测试；用户超范围叫牌仍按规则解释；1S-2S-3H 长套试探。
- 发牌器：shape `T/J/Q/K`、redeal 风格 predeal、新增评估器 stoppers/semiBalanced/suitQuality。
- 数字：v26 BB 384/557=68.9%（全约定 69.5%，fallback 38.4%，errors 0）；自对弈 fallback 64.7%（无状态 96.8%）；黄金 6/6；workspace 167、站点 171。
- 交接文档：`15-handoff.md`（未完成 P0–P3 清单、代码地图、命令、坑）；`baselines/baseline-v26.json`；`baselines/deal-class-bench.json`（v26：3800/3800，0 错误，fallback 7.2%/60.2%）。


## 2027-01-01 收尾（2/1 推理 + 交接）
- 1D-P-2C：标准 2/1 约定为 13+（`r_1d_2c` 为 4+ C）。同伴只按叫品含义理解；用户手牌低于门槛仍按该叫品体系含义传播（`mode:'user'` + `modeDetail.gap='outside-rule'`）。v26 误改为 12+ 的记载作废。
- 修复 `/api/systems/[slug]` 256KB body 限制导致约定开关保存 413（放宽 4MB）；系统 E2E 2/2 恢复。
- 交接文档：`15-handoff.md`（含 BB 对照落地程度、Redeal 差距、P0–P3 待办、命令/坑）。E2E 8/8、smoke 20/20、workspace 167、站点 171。

## 2027-01-02（v27–v28：同伴按叫品含义理解）
- 标准 2/1 恢复 13+；shows/Alert 写体系含义。用户叫出已定义叫品时，同伴按正常叫品理解，不根据叫牌人实际手牌改口。
- v28：1♦ 后 11-12 点 6+ 梅花叫 3♣ 邀请，并补开叫人再叫。BB 385/557 = 69.1%。
- 测试：workspace **173**、站点 **171**；`continuation.test.ts` / `inference.test.ts` / `generator.test.ts` 覆盖 13+ 与同伴读牌。

## 2027-01-02（v31：规则可编辑，叫牌仍未全面达到 BB）
- `/systems/[slug]` 可编辑具体规则；预置体系普通用户只读。改规则后练习使用新版本，保存记录写入开局版本。
- Redeal 分布与 DD 对拍通过。叫牌：两组 200 副不劣于 BB；400 副验证集 5.225 vs 4.66，尚未达到「至少持平」。
