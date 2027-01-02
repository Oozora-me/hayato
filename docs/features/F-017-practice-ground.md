---
id: F-017
title: 桥牌练习场（阶段 1 进行中）
status: draft
introduced: unreleased
last_updated: 2027-01-02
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
| 2027-01-01 | 下一轮大重整准备：基线快照工具（`analyze:baseline` / `analyze:diff`）、对拍语料脚本（`scripts/fetch-bb-corpus.mjs`）、TDD 与需求-测试对应约束、设计 `08`、映射审计 `09` | `workspace:test` 81 通过（bench 4）；`npm test` 171 通过；`validate:systems` 6/6；基线快照 `baselines/baseline-v21.json`（BB 298/557 = 53.5%，自对弈 fallback 51.1%） |
| 2027-01-01 | 能力基线与外部审阅复核：`10-capability-baseline.md` + `capability-inventory.json`（BB 32 / Redeal 18 = 50 项，done 13 / partial 21 / missing 16）+ 自检 `npm run check:inventory`；独立复测确认 6 条非法规则、300 副 fuzz 非法 9 副(3.0%)/冲突 2 次、57 条禁用约定无替代、12 对同优先级、黄金覆盖 18/876；`08` 增 Step 0 止血 | `check:inventory` 通过；fuzz/审计脚本实跑（未改引擎代码）；文档索引与 08/09/10 交叉核对 |
| 2027-01-01 | Step 0 止血（TDD）：L0 静态规则合法性 `RULE_CALL_ILLEGAL`、chooseBid legalCalls 过滤 + autoCall 校验、修 6+2 条非法规则、同优先级冲突 12→0、多分支 `partner_last_call` 守卫、when 数组匹配、移除 `preferBalanced`；体系 v22 | workspace 94 / site 171 / validate 6/6；300 副 fuzz 非法 0、errors 0（修前 9/2）；基线 v22：BB 53.5% 不变、自对弈 fallback 51.1% 不变 |


## 2027-01-01 第三批迭代（v24）
- 修复：Pass 预校验误报（action 占位候选）、2C-4S-4NT-5C-6S-6NT 乱叫、1m-1M-1NT 后续未定义、负/重开叫加倍被 Pass 成 1Dx/1Sx、对方加叫后无争叫、1NT 争叫双高花冲突。
- 新 UI：发牌条件级联选择；练习场复用 DdPanel（Par 读法说明）并可点击进入双明手分析模式；推断抽屉；体系校验报告、学习模式、状态搜索；后台练习场配置；Alert 琥珀角标。
- 评测：flow 200 副×双场景（PAR 3.5%，7.4 IMP）；38 类×100 副牌型基准（3800 副，0 错误）；BB 378/557=67.9%。
- 未完成：打牌实战、BB 超集剩余 151 例、全流程 PAR 提升、仲裁接入。

| 2027-01-02 | v30：叫牌回放恢复 GF/将牌；BB 默认 77.6%、全约定 78.1%、自对弈 fallback 0，`gap-gate` 通过。发牌补 Shape 代数、SmartStack、Redeal 分布对照；1NT 允许 5332 五张高花且不再否认五张高花 | `workspace:test` / `npm test` / `typecheck` / `validate:systems` 通过；baseline-v30 gate 10/10；练习台 balanced 与 `(54)xx-(54)(40)` 实发验证 |
| 2027-01-02 | v31：体系页可编辑具体规则；练习保存记录使用开局锁定的体系版本。叫牌补邀请、竞争和再叫。400 副对 BB 仍未过线 | D37 E2E 通过；BB 450/557；固定/独立 200 副不劣于 BB；400 副 5.225 vs 4.66 |
| 2027-01-02 | v34：发牌补 Redeal 手牌指标、单套 Evaluator、脚本生命周期和双明手逐张首攻。叫牌补 RKCB 低花落位、3♥ 邀请缺口和 1♠ 后再叫红心。无敌手/有敌手六组正式配对均不弱于 BB，尚未显著优于 | 练习台 QP 条件实发通过；引擎 270、体系 37、发牌 30、约束 21、练习条件 13 通过；`16-bench-report.md` |
| 2027-01-02 | 练习台快捷牌型改成搜索加分类卡片，四家条件默认展开；叫牌结束去掉重复定约，推断改称叫牌含义并展示过程。体系页改成叫牌路径，子状态「或」牌型不再误报。后台白名单改成多选用户，保存用 Toast。 | 体系校验警告测试、练习条件筛选测试；说明见 `17-capability-brief.md` |
| 2027-01-02 | v36：1NT 转移后超级接受 3♥/3♠ 接到独立续叫局面。默认体系校验警告 0。规则编辑下拉改用统一选择器，练习场和体系页改用站点同一套页宽。 | 超级接受续叫测试、内置体系 0 警告测试 |
| 2027-01-02 | 学习模式「查看该状态规则」会滚到规则区。规则按开叫、应叫、再叫、再应叫、争叫分类，点选后不再整页上下跳。练习台设置改成网格，并照顾窄屏。发牌和叫牌能力分别写在 `18-deal-capability.md`、`19-bid-capability.md`。 | `tests/auction-phase.test.ts`；体系/练习 E2E |
| 2027-01-02 | 体系页改回局部流转图，只画当前局面的来路和去路。练习台约定叫改到设置区多选；四家条件和脚本放进抽屉，配置后显示标记。练习场导航改用练习图标。窄屏流转图改成上下排列。 | `tests/rule-forest-neighborhood.test.ts`；体系/练习 E2E |
| 2027-01-02 | v38：`1♣-1♠-2♥` 逆叫后补第四花色 `3♦` 及后续，逆叫局面不再 Pass。规则不匹配原因改成「你上一口叫品是…」「开叫方是我方…」。体系页学习模式改成弹窗，局面列表去掉后续芯片；练习表单标签在上、控件等高。窄屏约定叫开关和局面列表不再横向撑出页面。 | `continuation.test.ts`、`facts-v2.test.ts`；体系/练习 E2E |
| 2027-01-02 | v43：逼叫性 1NT、逆叫、第四花色和 2/1 逼局在未到局且未被争叫时不能 Pass。默认路径只显示已启用约定叫。学习模式在弹窗里直接看该状态规则。约定叫可打开定义和后续。阻击开叫接到应叫局面。体系页增加按约定叫审阅。 | `facts-v2.test.ts`、`continuation.test.ts`、`tests/convention-path.test.ts`；体系 E2E |
| 2027-01-02 | v44：一阶开叫统一 12+（2/1 应叫保持 13+）。体系模块按可用性重做：详情页拆成「规则森林 / 约定叫开关」两个标签页；校验与审阅收成一条状态条；叫牌路径图默认收起；规则卡改紧凑可展开（后续叫品始终可见）；移动端用局面下拉替代长列表；体系库卡片改紧凑、增加更新时间、搜索清空与「新建体系」卡片。 | 开叫 12+ 新增 3 条引擎用例 + 体系断言，黄金样例 `open-1h-limit-raise` 更新；体系 E2E 2/2、全量 E2E 35 pass/2 skip、smoke 20/20、站点单测 184、workspace 416 |
