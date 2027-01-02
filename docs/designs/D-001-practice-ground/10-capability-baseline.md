---
id: PD-001-10
title: D-001 · 10 能力基线（BridgeBidder / Redeal → hayato 设计 · 现状 · 差距）
status: draft
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 10 能力基线（前置逻辑梳理）

> 目的：把“到底有哪些功能、我们打算怎么做、做了多少、差多少”变成**可核对清单**，不再凭印象推进。
> 机器可读清单：`capability-inventory.json`（自检：`node scripts/check-capability-inventory.mjs`，校验字段与所有证据路径存在）。
> 配套：`08-v2-refactor-design.md`（下一轮设计）、`09-test-traceability.md`（需求↔测试）、`baselines/baseline-v21.json`（实测基线）。

## 0. 结论先行

- **能力清单 50 项**（BridgeBidder 32 / Redeal 18），按严格口径（done = 有实现 + 有自动化测试/实测证据）：
  - **done 13（26%） / partial 21（42%） / missing 16（32%）**；
  - BridgeBidder 32：done 8 (25%) / partial 14 (44%) / missing 10 (31%)；
  - Redeal 18：done 5 (28%) / partial 7 (39%) / missing 6 (33%)。
- 外部审阅的 4 个 P0 **全部由我独立复测确认**（我自己写了 fuzz 与静态审计，见 §2）；另外核实了 18 条校验告警、57 条“禁用约定无替代”、12 对同状态同优先级规则、`preferBalanced` 死配置、黄金覆盖 18/876。
- **差距本质**：不是规则数量，而是 ① 状态层按精确序列枚举 + 多分支规则守卫缺失（anchored token 相对座位固定，之前“敌我混淆”表述已纠正）；② 引擎缺合法性防线；③ 软拟合/仲裁兜底是死路；④ 验证基建（黄金/门禁/属性/快照）近乎为零。Step 0 已止血 ②（见 §10）。产品化（练习台、体系库、规则森林图、约定叫开关、双明手）是我们领先的部分。
- **顺序（已写入 08/09）**：`Step 0 止血（已完成：合法性过滤/非法规则/同优先级冲突/分支守卫/死配置，先测试后实现）` → `M1 门禁+自动黄金` → `M2 状态 v2 + facts v2 + 动作 + 裁决降级` → `M3 规则家族/精确体系/发牌 Shape` → `M4 仲裁/调参/SmartStack/DD 过滤/Redeal 对拍`。
- **未验证项（先声明）**：BridgeBidder 自身 pytest 基线未跑（缺依赖）；Redeal 未能克隆/运行（GitHub 504），其清单来自 README 原文，**没有任何运行时对照数字**；不能声称“≥ Redeal”。

## 1. 来源与核实方法

| 来源 | 版本/依据 | 核实方式 | 局限 |
| --- | --- | --- | --- |
| BridgeBidder | `eyalbenzvi/BridgeBidder` @ `84d2019`（无 LICENSE） | 本地克隆 `/tmp/bridgebidder-check`；核对 README、`src/bridgebidder/*`（domain/evaluation/constraints/system/inference/engine/api/cli）、`tests/*.py` 100 个 test 函数、`tools/*`、`systems/two_over_one.yaml`（**261 contexts / 1506 rules / 662 带 when / 15 个 convention id**） | 自身 pytest 未运行；未拷任何文件进仓库 |
| Redeal | `anntzer/redeal` master `README.rst`（2027-01-01 WebFetch 原文） | 逐段提取：accept/predeal/Shape 代数/Evaluator/SmartStack/DDS/CLI/GUI/Python API/脚本生命周期 | 克隆 504，未运行；清单仅 README 级 |
| 外部审阅报告 | `tmp/qa-20261231/ENGINE-DEEP-REPORT.md` 及对话中的能力对照 | **不直接采信**；写独立脚本重跑（`tmp/verify-review-fuzz.ts`、`tmp/verify-review-audit.ts`）并与基线快照交叉 | 报告中的 Undo 首次误差已由审阅者自行修正 |

## 2. 外部审阅结论复核（独立复测）

| 审阅项 | 审阅报告 | 我的独立复核（2027-01-01） | 结论 |
| --- | --- | --- | --- |
| P0-1 规则叫品非法 | 静态 6 条 + `rebid_1d_2x` 分支守卫缺失（deal 270） | 检查 JSON：`comp_1nt_2h` 有 `2C/2D`，`comp_1nt_2s` 有 `2C/2D/2H`，`comp_1nt_2d` 有 `2C`；`rebid_1d_2x` 10 条规则仅 3 条带 `partner_last_call` 守卫。**补充核实**：该状态 anchored pattern token 相对座位固定，同伴叫 2H，不是“对手争叫”；问题准确说是多分支未设守卫。ToB 静态检查还发现 `weak2_cont_*_newsuit` 2 条同类非法规则 | ✅ 确认（表述已纠正） |
| P0-2 引擎无合法性防线 | 300 副 7 副非法(2.3%)、1 崩溃 | 读码确认 `chooseBid` 不过滤 `legalCalls`、`autoCall` 不校验；我独立跑 300 副：**2250 决策（hard 1128 / fallback 1122 = 49.9% / soft 0），errors 2（0.7%），非法序列 9 副（3.0%）**（种子不同，比例一致） | ✅ 确认（我方复测略高） |
| P0-3 同优先级冲突 | 9 对实弹、弱二 5-5 必崩 | 静态：5 个状态里 **12 对**同状态同优先级不同叫品；`resp_2d/2h/2s` 新花规则同为 priority 165，requires 均为「10+ HCP 且该花色 5+」→ 双套同时命中；fuzz 命中 2 次冲突（`r_rebid_1d_1m_2h/1s`、`r_rebid_1c_1m_2nt/2s_reverse`） | ✅ 确认 |
| P0-4 竞争序列无状态 | 自对弈 fallback 50%，其中 80% no-state | 基线 120 副：fallback 437/855=51.1%、no-state 350=80.1% of fallback；300 副 fuzz fallback 49.9% | ✅ 确认（基线数字为准） |
| 结构审计：18 warn | 均为 CHILD_PATTERN_MISMATCH（校验器对抽象 pattern 过严） | `validateSystem` 输出 errors 0 / warnings 18，全部 `CHILD_PATTERN_MISMATCH` | ✅ 确认 |
| 禁用约定无自然替代 | 57 条 | 脚本按“同状态同叫品无替代”统计 = **57**（含 RKCB/Splinter/Jacoby/Ogust/双路等） | ✅ 确认 |
| 黄金集覆盖 | 18/876（2%） | 基线快照 `golden.coveredRules=18, uncoveredRules=858`（合计 876） | ✅ 确认 |
| `preferBalanced` 死配置 | 校验/存储有、采样未用 | grep 确认仅出现在 `bridge-deal` 的 spec 校验/赋值 | ✅ 确认 |
| BridgeBidder 557 对拍 | 298/557 = 53.5% | 基线快照：298/557、fallback 277（49.7%）、all-conventions 310（55.7%）、errors 0、soft/arbitrated 0 | ✅ 确认 |
| BridgeBidder 自身基线 / Redeal 运行时 | 均未跑 | 我也没有跑成（缺 pydantic/pytest；GitHub 504） | ⚠️ 未验证（保持“不声称优于”） |

## 3. BridgeBidder 能力清单（32 项）

> 状态口径：✅ 完成 = 实现 + 自动化测试/实测证据；◐ 部分 = 有实现但未生效/覆盖不足/缺测；✗ 缺失 = 未实现或仅设计。

| 编号 | 能力 | 状态 | 我们怎么做（设计） | 差距/未验证点 | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| BB-01 | 牌/手牌/叫品/叫牌合法性/轮转/定约（domain） | ✅ 完成 | 同一套领域模型作为所有包的底座；测试覆盖解析、合法性、X/XX、定约与轮转 | 无 | — |
| BB-02 | 复式计分 + IMP 换算 | ✅ 完成 | int/undeclared/doubled 与 IMP 表；DD/仲裁计分共用 | 无 | — |
| BB-03 | 可插拔 Evaluator 注册表（零引擎改动扩展） | ✅ 完成 | createRegistry(extra).register；约束 eval 节点按名查表 | 注意：外部注册入口已具备但需补独立测试与文档示例 | — |
| BB-04 | Evaluator 库完整度（24 项测试：adjusted HCP/dist points/total points/rule_of_26/LOTT/suit quality/stoppers/balanced/suit_length_diff/keycards+queen 等） | ◐ 部分 | 逐步补齐：adjustedHcp、shortnessPoints(需将牌上下文)、totalPoints(support-aware)、LOTT、suitQuality、stoppers、balanced 分类器、ruleOf26 带 partner range | 现有 14 个评估器；缺约 8-10 个 BB 评估器；将牌/配合上下文参数（args.trump）未贯穿 | M3 |
| BB-05 | 约束模型：区间+特征+Shape + any_of/not 组合 + 精确满足 | ✅ 完成 | Constraint DSL 支持 and/or/not/hcp/suitLength/shape/holds/eval/ref/seat；统一给发牌/叫牌/校验复用 | Soft 阈值加权与 BB 有差异（待 tune-engine 标定） | — |
| BB-06 | 软拟合评分（sigmoid 边界、否定锐化、可数阈值锐化） | ◐ 部分 | scoreSoft 已实现并测试；本轮后必须真正参与裁决（P0 修复），权重进 EngineConfig/后台调参 | 基线 BB 557 与自对弈中 soft 模式命中均为 0（fastThreshold 死路）；两次入口被绕过 | M2 |
| BB-07 | 约束交集（intersection）与 Box 摘要（用于采样修复/解释） | ✗ 缺失 | 新增 intersectConstraints / constraintBox：区间求交、anyOf hull、否定单边盒；采样前约束合并与解释推导 | 未实现 | M4 |
| BB-08 | 体系 DSL：contexts/patterns（字面/交替/通配/有界 bid<2H/前导 ...）/特异性排序 | ✅ 完成 | pattern 编译器+matchSpecificity（anchored 1000 + literal*10 + tokens）；精确优先于后缀 | 无 | — |
| BB-09 | 体系格式：标准 YAML 知识库 + system_path 可切换（及 expand 宏） | ◐ 部分 | 保留 JSON 为主；导入导出兼容 YAML 子集；宏在生成器（scripts/build-2-1gf）展开而不在运行时；不追求 BB 全 YAML 语法 | 自研 YAML 仅覆盖体系结构，不支持 BB 的 expand/$M/$oM/expand_pairs（已决定用生成器家族替代） | M3 |
| BB-10 | 模板展开：expand / expand_pairs / $VAR / $oM | ✗ 缺失 | 在生成器（生成 2/1GF 状态/规则的脚本）做家族模板展开，产物 JSON 可读可审；不引入运行时模板引擎 | 规则家族仍靠手写/临时 py 脚本 | M3 |
| BB-11 | when 事实门：opening_seat/passed_hand/vulnerability/we_hold_contract/partner_suit/unbid_suit/cheapest_in_suit/config | ◐ 部分 | facts v2 已设计（partner_opened/opp_suit/highest_bid/phase 等）+ when 组合 all/any/not；按 gate 需要逐项补齐 | 缺 vulnerability/opening_seat/we_hold_contract/cheapest_in_suit；partner_suit 语义模糊（多分支混用已由分支守卫+合法性过滤缓解） | M2 |
| BB-12 | 规则字段：priority/requires/shows/denies/establishes/alertable/convention/negative_inference_weight/announce/penalty_pass | ◐ 部分 | 结构字段基本对齐（alert/denies/establishes/convention/derivedDenies）；announce/penalty_pass 视为不需要或并入 alert/explain | 缺 announce 独立字段与 penalty_pass 语义；derivedDenies 作用域与 soft 路径测试不足 | M2 |
| BB-13 | 派生 denies：同情境更高优先级且 when 成立规则取反（strong/soft，作用域受限） | ◐ 部分 | chooseBid 已按 higher priority + whenOk + shows 生成 not(shows)，最多 8 条；补作用域（同状态/仅本方）与单测，修复 applyInference 注释所述的归属不确定 | 仅一条单测；soft/作用域/写入 knowledge 的 shows vs denies 归属需验证 | M2 |
| BB-14 | 按座位知识描述（正/负约束 + 解释覆盖） | ◐ 部分 | ConstraintContext.bySeat shows/denies/establishes；推断面板读取；补 explanation overlay 与 inference 测试 | applyInference 中 rule shows/denies 归类靠 strength 猜测，注释自承不确定；缺推断面板内容级断言 | M2 |
| BB-15 | fallback 层（engine never lacks candidate；undiscussed 标记） | ◐ 部分 | 仅硬/软都无候选或配置禁降级时 fallback Pass 并显式标记；用户自选未知叫品标 undiscussed | BB 的通用 fallback 候选（自然读法）未实现；当前 fallback 多为 Pass，导致 49.7% fallback 与体验问题 | M2 |
| BB-16 | 知识库覆盖（261 contexts / 1506 rules / 15 conventions） | ◐ 部分 | 目标不是复制 BB；用 M2 状态 v2+家族生成把 2/1GF 覆盖做全（清单口径 D31），以 BB 557 场景为外部对照 | v21：173 主状态+6 共享/876 规则/13 约定叫；BB 557 通过 53.5%；缺口归因 NO_STATE 169(65%) | M2 |
| BB-17 | 决策管线 快速软路径（soft>=0.9 胜出） | ◐ 部分 | 保留 hard → fast soft；修复 soft 路径不被使用与阈值/降级逻辑（见 P0-1） | 基线 BB/自对弈 soft 命中均为 0；软分低于 0.9 直接 fallback，无降级 | M2 |
| BB-18 | 模拟仲裁（2-4 候选、一致采样、四座 rollout、DD、IMP 显著性、预算降级） | ✗ 缺失 | 按 08 §5：chooseBidAsync + SamplerPort/SolverPort；同步路径降级为最高软分并标 soft+degraded；真实仲裁完整实现 M4 | 仅类型/配置占位，仲裁分支只设 degraded=true 然后掉 fallback | M4 |
| BB-19 | 拍卖一致采样（固定手牌 + 重放叫牌满足正负推断 + 对手解释约束） | ✗ 缺失 | 在 bridge-deal 增加 sampleConsistentDeals（固定座位手牌 + 约束 + accept 重放 partner 决策），带预算/种子 | 仅有 createSampler 的纯约束采样与采样测试 | M4 |
| BB-20 | DD 适配协议（endplay DDS + 启发式降级） | ◐ 部分 | DdsSolver/fromDdsTable/缓存/Worker/Node 适配已实现；规则/仲裁使用；启发式降级与 dd_score 单口待补 | 无启发式 fallback；DD 未接入仲裁/发牌过滤 | M4 |
| BB-21 | choose 与 explain 同源（invariant） | ✅ 完成 | 同一 DecisionSetup；explainBid 复用 chooseBid 结果；测试断言一致 | 无 | — |
| BB-22 | 自对弈 / 重放 / undo 不变量（自洽、GF 不被 pass 掉） | ◐ 部分 | Session apply/autoCall/undoTo/replay；补 GF 不变量与合法叫品防线（P0-2） | 审阅+自测复现：autoCall 无合法性校验，300 副 9 副非法叫牌(3.0%)、2 副冲突崩溃；无 GF 不变量测试 | M1 |
| BB-23 | 对手叫牌解释约束（opponent explanation constraints 输入） | ✗ 缺失 | BidRequest 支持对手 alert explanation(constraint) 合并进 knowledge；Prompt/API 兼容可选 | 未支持；影响外部对拍/真实对手解释利用 | M3 |
| BB-24 | CLI：choose / explain（含 --no-arbitration） | ✗ 缺失 | 新增 `bridge-bench bid` 子命令调 chooseBid/explainBid，输入 JSON，便于回归/调试 | 当前 CLI 只有 validate-systems/gap-report/baseline | M2 |
| BB-25 | 每请求可覆盖 config / 切换体系（system_path/config flags） | ✅ 完成 | loadSystem overrides（conventions/config）、EngineConfig 合并；站点 settings.practice_engine_config 与练习局覆盖 | 无 | — |
| BB-26 | 语料门禁（固定种子自对弈 + par loss/fallback/misbid 阈值） | ✗ 缺失 | gap-gate.json + baseline 阈值（BB pass/fallback/selfplay/no-state/errors/性能）；后续加入 par loss/misbid 指标 | CLI corpus-gate 仍是返回 2 的占位；无 par loss/misbid 计算 | M1 |
| BB-27 | 阈值调参工具（tune.py：坐标下降 + train/test） | ✗ 缺失 | 在黄金集+固定种子语料上对软拟合权重/阈值/仲裁门槛做坐标下降；产出默认值写回配置并记录 | 未实现；EngineConfig 默认值仍手工设定 | M4 |
| BB-28 | 自对弈收集/裁决/遗憾/盲审/BEN 对照工具（harvest/adjudicate/regret/blind_review/compare_ben） | ✗ 缺失 | 先做 harvest+adjudicate（配对前后对照）、regret；盲审与 BEN 对照后置 | 仅有 gap-report / baseline | M3 |
| BB-29 | 回归语料（tests/data 557 场景 / 179 目标） | ◐ 部分 | scripts/fetch-bb-corpus.mjs 拉取 557 场景到 .cache（不拷仓库文件）；analyze:gaps/baseline 使用；当前 298/557=53.5% | 未进门禁；通过率距 ≥75% 门槛差 21.5pp；BB 自身基线未跑 | M1 |
| BB-30 | 不变量/属性/快照/性能预算测试 | ◐ 部分 | 补属性测试（发牌必满足约束、叫品必合法、确定性）、GF 不变量、解释快照、性能基线阈值 | 仅有基线性能快照；缺 500 副属性测试、解释快照、GF 不变量（D39） | M1/M2 |
| BB-31 | 解释快照库（22 frozen explanation snapshots） | ✗ 缺失 | 扩黄金格式：决策全字段快照（候选摘要/alert/establishes/derived denies/explain） | 黄金集只断言 call/ruleId/alert/mode；未冻结 explain 与推理列表 | M1 |
| BB-32 | 工程决策日志（DECISIONS.md 风格） | ✅ 完成 | D-001 文档包记录决策/变更；后续 ADR 落 docs/adr | 无 | — |

## 4. Redeal 能力清单（18 项）

> 说明：Redeal 本身是“通用发牌/脚本生成器”，与我们的练习场不是同类产品；对照的是**发牌能力**（D28/D36）。其 README 之外的细节未运行验证。

| 编号 | 能力 | 状态 | 我们怎么做（设计） | 差距/未验证点 | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| RD-01 | 以 accept(deal) 回调自由筛选发牌 | ◐ 部分 | DealSpec.accept 已实现（TS 回调）；可选脚本沙箱后置（不做任意 Python） | 有 JS accept 回调但无脚本执行/沙箱与 CLI 入口 | M3 |
| RD-02 | predeal / stacked hands（部分牌/逐门指定） | ◐ 部分 | predeal 字符串 + fixedCards；补齐缺门/部分花色语法与测试 | 预置牌语法与 Redeal（`- A - -` 逐门）不完全兼容 | M3 |
| RD-03 | 脚本生命周期 initial/accept/do/final + --accept | ✗ 缺失 | 库层暴露 onAccepted/final 统计回调；CLI 另立；不追求 Python 兼容 | 无 do/final/统计回调与脚本入口 | M3 |
| RD-04 | Shape 代数：有序/乱序、x 通配、T/J/Q/K、并(+)/差(-)、balanced/semibalanced 预置 | ✅ 完成 | `Shape` 集合、`+`/`-`、`balanced`/`semibalanced`；练习台牌型框可直接输入 | 无 | — |
| RD-05 | 向量加法 Evaluator（HCP/controls/top3 等） | ✅ 完成 | EvaluatorDef + 内置 hcp/controls/top3/ltc/...；args 贯穿 | 无 | — |
| RD-06 | SmartStack（单座位 Shape+Evaluator 区间预计算分布加速稀有牌） | ✅ 完成 | `DealSpec.smartStack` + 单座位 shape 自动启用；7xxx/20-22 与 predeal 有测试 | 目前 Evaluator 仅 HCP | — |
| RD-07 | DD 接口：dd_tricks / dd_score / dd_all_tricks | ◐ 部分 | DdTable 全表 + par 已给；补单副 ddScore 便捷函数与缓存策略文档 | 无可直接按定约取墩/计分的单口（可从表算）；无启发式降级 | M4 |
| RD-08 | 发牌阶段 DD 过滤（生成时用双明手条件筛选） | ✗ 缺失 | DealSpec 增加 dd 约束（需在 Node/CLI 路径可用），拒绝采样中用 solver 过滤 | 未实现 | M4 |
| RD-09 | 统计输出（tries 计数与示例统计聚合） | ◐ 部分 | DealResult.attempts 已返回；补批量统计（尝试数分布、接受率、耗时）与 CLI/报告 | 仅单次 attempts 与 baseline 平均尝试数；无分布/聚合输出 | M3 |
| RD-10 | 可复现发牌（seed） | ✅ 完成 | mulberry32 fork，同 seed 同牌；测试+Batch 复现 | 无（Redeal README 未提供 seed 级保证，我们更强） | — |
| RD-11 | CLI：-n / -N -S -E -W / --accept / --format=long / -v | ✗ 缺失 | 新增 `bridge-bench deal` 子命令（条件 JSON/模板、-n、seed、输出格式） | 无发牌 CLI | M3 |
| RD-12 | 交互 GUI（redeal --gui） | ◐ 部分 | 练习台发牌条件编辑器（38 个分类模板 + 四家高级条件 + 实时摘要/校验）为 Web 等价物；独立生成器页后置 | 无独立发牌工具页/导出格式化牌局；仅作为练习设置的一部分 | M3 |
| RD-13 | Python API：Deal.prepare(...) / 生成器对象 | ✅ 完成 | dealConstrained / generateDeals / createSampler 导出；类型化 DealSpec | 无 | — |
| RD-14 | 示例脚本库（examples/ 常见场景脚本） | ✗ 缺失 | 以条件模板+测试用例替代示例脚本；补 CLI/文档示例集 | 只有单测与 UI 模板 | M3 |
| RD-15 | 不可满足诊断（Redeal 无 / 我们承诺超越） | ✅ 完成 | DealUnsatisfiableError + explainDealFailure 中文 hint；测试覆盖 | 无（超越项） | — |
| RD-16 | 稀有约束性能基准（SmartStack 对照） | ◐ 部分 | baseline 增加稀有条件（如 22-24 均型/5-5 双套）耗时与尝试数；作为性能门槛 | 目前只测 15-17 均型（10 次尝试）；无稀有条件基准 | M4 |
| RD-17 | 与 Redeal 同约束分布差分测试（D36） | ◐ 部分 | `redeal-parity.test.ts` 对南家 15-17 balanced 抽样对照 HCP/牌型频率 | 仅一组约束；无独立 `bench:redeal` CLI | M4 |
| RD-18 | Hand/Deal 对象模型（.north.spades/.hcp/.shape 等便利访问） | ✅ 完成 | HandView 提供 length/hcp/has/shapeOf；Deal 按座位取 Hand；测试覆盖 | 无 | — |

## 5. 前置设计决策（我们到底怎么做）

1. **状态模型先改，不再堆规则**：保留 173 个精确状态；新增后缀通用状态（`...`）+ `state.when`（facts v2）+ `state.priority`；精确（anchored）恒优先；并列报错保留但由静态 `POTENTIAL_STATE_AMBIGUITY` 提前拦截（08 §3.2/§4）。
2. **facts v2 是“分支/角色可读表达”的基础**：补齐 `partner_opened_suit / opp_suit / highest_bid_by / phase` 等字段；现有 `partner_suit` 语义不变以保持兼容（08 §3.1）。
3. **规则动作替代硬编码叫品**：`raise/bid/cheapest/cue` 由上下文解析真实叫品，后续由带守卫的通用状态承接（action 规则禁止 `children`）；这样长尾状态不必逐序列枚举（08 §3.3）。
4. **引擎防线做硬约束**：`chooseBid` 任何输出必须属于 `legalCalls`；`autoCall` 复用 `apply` 的校验；遇到非法规则（数据错误）显式排除并记录，不允许静默写出非法序列（Step 0）。
5. **裁决保底不再等于 Pass**：软拟合候选存在时按 softScore 最高降级选择并标 `soft+degraded`；仲裁用 `chooseBidAsync + SamplerPort/SolverPort`，同步路径不阻塞（08 §5）。
6. **约定关闭要有自然替代**：`ConventionDef.fallback: 'rules' | 'none'`；家族生成器成对产出替代规则；`validateSystem` 以 `CONVENTION_NO_ALTERNATIVE` 拦截遗漏。
7. **模板宏放在生成期**：不引入运行时 `$M/expand_pairs`，由 `packages/bridge-system/scripts/build-2-1gf.mts` 生成状态/规则/黄金，产物 JSON 可审；`validate-v2` 与生成器幂等测试守护。
8. **测试/工具补齐顺序**：先门禁（`gap-gate` + autogolden + 基线 diff），再属性/不变量/快照，再 tune/harvest/adjudicate；Redeal 对照放 M4（先实现 CLI/采样基准）。
9. **不做/后置**：任意 Python 发牌脚本（用类型化 DSL + accept 回调满足练习场需求）、BB 全 YAML 宏兼容、BEN 对照、LLM/Z3（各自阶段）。

## 6. 差距量化与路线（按里程碑）

| 里程碑 | 关闭条目 | 主要内容 | 验收 |
| --- | --- | --- | --- |
| **Step 0**（已完成 2027-01-01） | 新增 P0 修复 + 测试 | chooseBid 合法性过滤、6+2 条非法规则、弱二/再叫冲突、多分支守卫、autoCall 校验、preferBalanced 移除 | 300 副 fuzz 非法 0 / 冲突 0；`workspace:test` 94、site 171、validate 6/6；BB 53.5% 不降 |
| **M1** | 5 项：BB-22、BB-26、BB-29、BB-31（+ BB-30 M1/M2） | legal/invariants 测试、gap-gate、回归语料进门禁、解释快照、golden prefix/autogolden | 门禁脚本可失败退出；黄金覆盖可反推规则 ≥80%；BB errors 0 |
| **M2** | 9 项：BB-06、BB-11、BB-12、BB-13、BB-14、BB-15、BB-16、BB-17、BB-24 | facts v2、状态 v2、action DSL、裁决降级、派生 denies/知识写入修复、CLI bid | BB 默认 ≥75%、fallback ≤20%；自对弈 fallback ≤10%、无状态占比 ≤5%；soft 模式出现 |
| **M3** | 13 项：BB-04、BB-09、BB-10、BB-23、BB-28；RD-01/02/03/04/09/11/12/14 | 评估器补齐、生成器家族、模板宏、对手解释约束、工具链；Shape 代数/发牌 CLI/predeal/统计 | BB ≥85%；Rule 清单覆盖；Redeal 发牌特性抽查通过 |
| **M4** | 10 项：BB-07、BB-18、BB-19、BB-20、BB-27；RD-06/07/08/16/17 | 仲裁、一致采样、约束交集/Box、tune、SmartStack、DD 过滤、Redeal 对照 | BB ≥90% 且 fallback <5%；有 Redeal 实测数字；D34 配对目标 |

## 7. 本轮核实记录（命令与结果）

- `node scripts/check-capability-inventory.mjs`：50 条，证据路径全部存在，退出码 0。
- 独立 fuzz `npx tsx tmp/verify-review-fuzz.ts`：300 副 / 2250 决策 / hard 1128 / fallback 1122（49.9%）/ soft 0 / errors 2 / 非法 9 副；示例：`1NT 2S -> S 2H`、`2H P 3S P -> E 3H`、`1D P 1H P -> 冲突 r_rebid_1d_1m_2h/1s`。
- 静态审计 `npx tsx tmp/verify-review-audit.ts`：validate errors 0 / warnings 18（全 CHILD_PATTERN_MISMATCH）；禁用约定无同叫品替代 57 条；同状态同优先级不同叫品 12 对 / 5 状态。
- 基线快照 `baselines/baseline-v21.json`：BB 298/557（53.5%）；黄金 18/876；自对弈 fallback 51.1%、no-state 80.1%；性能 loadSystem 6.4ms / chooseBid 0.25ms / deal 0.56ms。
- 回归：workspace 81 通过、site 171 通过、validate 6/6、typecheck 通过（本轮不改引擎行为，仅新增基线/审计工具与文档；上述 fuzz/审计脚本在 `tmp/`，不进仓库）。
- 未验证：BridgeBidder pytest、Redeal 运行、BB 的 par loss/misbid 指标（我们还没实现）。

## 8. 立即下一步（TDD 顺序；先写失败测试）

1. `packages/bridge-engine/tests/legality.test.ts`（先红）：`chooseBid` 返回必在 `legalCalls`；300 副 session fuzz 非法 0；`autoCall` 不绕过校验。（对应 D7/D35）
2. `packages/bridge-system/tests/rule-legality.test.ts`（先红）：对每个精确状态校验「规则静态叫品 > pattern 最高叫」；先处理 `comp_1nt_2d/2h/2s` 6 条，改为合法规则或加合法 when/requires。（对应 D5/D31）
3. 弱二新花合并：`packages/bridge-engine/tests/expanded.test.ts` 增 5-5 双套用例，断言确定叫品而非 `SystemConflictError`（例如取最高花色或约定 3♣ 接力），同步修规则 priority/合并 action。（D7）
4. ~~`rebid_1d_2x` 分支守卫~~（已完成）：`1D P 2H P` 不给非法 2D、`1D P 2C P` 均型低限 2NT；`when` 增加数组匹配修复；剩余 L2 静态场景审计见 11。
5. `preferBalanced`：先测试「声明 preferBalanced 时分布是否变化/是否被拒绝」→ 决定接线或删除字段，禁止死配置。（D28）
6. 以上止血全绿后，按 `08` §9 步骤 1–8 推进 M1→M2；每一步先写 `09` §5 对应测试。

## 9. 变更记录

| 日期 | 内容 |
| --- | --- |
| 2027-01-01 | 新建能力基线（50 项）+ 自检脚本；复核外部审阅 P0 与结构审计；更新 08 的止血清单与计数（876）；补 09 缺陷对应 |

## 10. Step 0 执行结果（2027-01-01）

- 测试先行：新增 7 个用例（rule-legality 4、legality 2、inference 3、expanded +2、deal +1、system +1），全部先红后绿。
- 修复：
  - `validateSystem` 新增 `RULE_CALL_ILLEGAL`（L0 静态合法性）并修复 comp_1nt 6 条 + 静态检查新发现的弱二续叫 2 条非法规则；
  - `chooseBid` 先过 `legalCalls`（候选排除 `legality`）、`autoCall`/`apply` 用 `IllegalCallError` 防线；
  - 同状态同优先级不同叫品 12 对 → 0 对（弱二新花高花优先、`rebid_1d_1m`、`rebid_1c_1m` 优先级拉开）；
  - `rebid_*_2x` 等多分支规则补 `partner_last_call` 守卫；`weak2_cont_*_newsuit` 补分支守卫；`when` 数组匹配 bug 修复；
  - `preferBalanced` 死配置移除（显式拒绝）。
- 实测：独立 300 副 fuzz 非法 0 / errors 0（修前为 9/2）；`workspace:test` 94、`npm test` 171、`validate:systems` 6/6；基线快照 `baseline-v22.json` 相对 v21：BB 298/557（53.5%）不变、自对弈 fallback 51.1% 不变、degraded 20→18。
- 未关闭（进入 M1/M2）：57 条约定无替代、Z3 冲突/gap、黄金覆盖 18/876、fallback 51%（状态 v2）、GF 全策略不变量。

