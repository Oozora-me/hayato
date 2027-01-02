---
id: PD-001-09
title: D-001 · 09 测试与需求对应（TDD 审计）
status: draft
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 09 测试与需求对应（TDD 审计）

> 目的：落实“**TDD 开发 + 测试与需求对应**”。本文是需求侧（`01-requirements.md` 的 D1–D41）到测试的映射单，也是下一轮大重整的测试先行清单。
> 状态：✅ 有实现且有对应测试　◐ 部分实现/部分测试　✗ 未实现或未测。

## 1. 约定（已写入 `AGENTS.md` 与项目记忆）

1. **TDD**：先写失败测试（对应需求/验收标准）→ 写实现使其通过 → 重构。修 bug 必须先补能复现的失败用例。
2. **需求标注**：每个测试文件顶部注明需求编号（如 `需求：D11 / D32`），用例名可带 `[D35]`。
3. **需求变更同步**：需求文档、映射表（本文）、测试三者一起改；没有对应测试的需求不算完成。
4. **门禁**：`npm run typecheck`、`npm test`、`npm run workspace:test`、`npm run validate:systems`、`npm run analyze:baseline`（对比上一份快照）、相关 E2E、`scripts/smoke.mjs`。

## 2. 现有测试资产清单（2027-01-01 盘点）

| 测试 | 数量 | 覆盖对象 |
| --- | --- | --- |
| `packages/bridge-core/tests/core.test.ts` | 13 | 牌/手牌/PBN/随机、叫牌合法性、定约、复式计分/IMP |
| `packages/bridge-constraints/tests/constraints.test.ts` | 14 | 约束校验/Shape/硬求值/诊断/席位作用域/软拟合/describe·negate·NNF |
| `packages/bridge-deal/tests/deal.test.ts` | 9 | DealSpec/predeal、种子复现、约束满足、accept、不可满足诊断、批量、采样、耗时 |
| `packages/bridge-system/tests/system.test.ts` | 12 | pattern 编译匹配与特异性、facts/when、validate 结构检查、load/resolve/overrides、歧义、stateKey/digest、YAML 往返 |
| `packages/bridge-engine/tests/engine.test.ts` | 11 | 开叫/1NT 应叫/争叫分支/fallback/冲突报错、explain 同源、会话 knowledge/undo/replay/autoCall |
| `packages/bridge-engine/tests/expanded.test.ts` | 11 | 弱二、默认约定叫开关、顺叫/逆叫/跳新花/争叫、1D-2C、1NT 再叫、Splinter/Jacoby/RKCB/Ogust/双路重询/负加倍 |
| `packages/bridge-solver/tests/solver.test.ts` | 7 | DDS 映射、缓存/并发/失败不缓存、Worker 协议/超时、Node 适配 |
| `packages/bridge-bench/tests/golden.test.ts` | 2 | 黄金集运行器、篡改预期报错、未覆盖规则统计 |
| `packages/bridge-bench/tests/baseline.test.ts` | 2 | 基线快照采集（质量+性能）、快照对比（百分比/ms） |
| `tests/practice-conditions.test.ts` | 14 | 发牌条件编译/快捷模板/弱二模板边界/牌型或/必含牌/预置牌/错误提示/指标/脚本生命周期/快捷牌型筛选 |
| `tests/practice-server.test.ts` | 7 | 访问白名单与设置、内置体系幂等、复制/校验/升版本/软删、记录 CRUD/不可变字段、保存牌局幂等+标签、用户状态 |
| `tests-e2e/practice.test.mjs` | 5 | 匿名受限、主流程（发牌/遮挡/叫牌/预检/撤回/推断/双明手/保存）、多场景+种子复现、首屏布局+弱二+Alert 角标、有敌手 |
| `tests-e2e/systems.test.mjs` | 2 | 匿名浏览体系库+规则树+图、管理员创建/改名/公开 Switch/约定叫 Switch/JSON 校验/删除 |
| 站点其他既有单测 | 155 | 与练习场无直接关系（既有功能回归；站点合计 171） |
| `scripts/smoke.mjs` | 20 项 | 本地/环境 smoke（页面与接口可用性） |

> 外部对照语料（BridgeBidder 557 场景）不入库；`scripts/fetch-bb-corpus.mjs` 克隆到 `.cache/bb-corpus/` 并转 JSON，供 `analyze:gaps` / `analyze:baseline` 使用。

## 3. 需求决策 → 测试映射（D1–D41）

| 决策 | 要点 | 现有测试/证据 | 状态与缺口 |
| --- | --- | --- | --- |
| D1 | 发牌→叫牌→双明手→保存为牌局 | E2E practice 主流程；`practice-server` 保存牌局幂等+标签 | ✅ |
| D2 | 座位默认 S 可选 N/E/W | E2E 多场景（S/W/E）；engine 会话 | ◐ 缺“座位改变后搭档/对手与 NS/EW 体系角色”的显式断言 |
| D3 | 结构化条件+模板+种子；自然语言后续 | `practice-conditions` 9；`deal` 9；E2E 同种子复现 | ◐ 自然语言发牌属阶段 2（LLM），未做 |
| D4 | shows/denies + 约束上下文 | `constraints` 14；`engine` knowledge/undo；E2E 推断面板展开仅断言标题 | ◐ 缺推断面板“具体 shows/denies 内容正确”的断言 |
| D5 | 第一版即完整体系 | 黄金 6 例覆盖 18/876 规则；对照语料 53.5%、自对弈 fallback 51.1% | ✗ 远未达到（根因见 07） |
| D6 | 2/1GF 与简单精确两套完整体系 | 仅 2/1GF 起步/扩充 | ✗ 简单精确未开始 |
| D7 | 唯一叫品+候选排除+推理链+冲突报错 | `engine` 冲突报错/explain 同源；E2E popover 候选与排除 | ◐ 推理链完整回放、记录内推理链断言缺失 |
| D8 | 约定叫体系默认+本局覆盖 | `expanded` 默认 8 开 5 关、Splinter 关闭；E2E 本局覆盖、体系详情开关 | ◐ EW 侧本局覆盖未测 |
| D9/D10/D37 | 可视化体系编辑器 | `tests/rule-editor.test.ts`、`tests/auction-phase.test.ts`、`tests/rule-forest-neighborhood.test.ts`、`tests/convention-path.test.ts`、`practice-server.test.ts`、`tests-e2e/systems.test.mjs` | 目标：主树及共享模板单条编辑、草稿试叫、非法输入拦截、权限、旧版本拒写与保存后重载；学习模式在弹窗内查看该状态规则；规则按开叫/应叫/再叫/争叫分类；流转图只画当前局面的来路和去路；窄屏上下排列；路径跟随启用约定叫；约定叫可查看定义与后续 |
| D10 | 公开/私有、匿名可看、登录可复制 | `practice-server` 复制/校验/升版本/软删；E2E 匿名看详情、点创建跳登录 | ◐ 缺“私有体系对他人不可见/不可编辑/不可复制”的跨用户权限测试 |
| D11 | 规则森林+共享子树+可视化 | `system` pattern/特异性/stateKey/共享子树校验；E2E 规则树+森林图（状态数从 API 动态读取） | ✅（共享子树的角色参数绑定未实现，属 D32 缺口） |
| D12 | 登录开关、游客 IndexedDB、登录落库 | `practice-server` 白名单/设置；E2E 匿名受限 | ◐ 缺登录开关 E2E；✗ 游客 IndexedDB 记录/回看未做 |
| D13 | 4×5 双明手表+Par+推理链回放 | E2E 断言 Par 卡片、隐藏/显示四明手；`dd-panel` 表格渲染 | ◐ 缺 4×5 表格逐格断言；✗ 推理链回放未做 |
| D14 | 保存到个人牌集+`practice` 标签；pending 不可保存 | `practice-server` 标签/幂等；E2E 保存为牌局 | ◐ 缺 pending 用户 403 的接口测试与“管理员无空间成员时兜底个人牌集”回归测试 |
| D15 | 资料索引（站内静态） | 无 | ✗ 未做（阶段 4） |
| D16 | 分阶段上线 | 流程约定 | ◐ 流程项，无自动化 |
| D17 | 有敌手与 NS/EW 体系可选 | E2E 有敌手完整叫到结束 | ◐ 未断言 EW 体系规则实际生效；EW 约定叫覆盖未测 |
| D18 | 完整记录可重放（体系快照/推理链/DD） | `practice-server` 记录 CRUD；DB 存 system_id+version、decisions、dd；E2E 记录页 | ◐ 有存储无回放；缺历史版本快照不可变测试与回放测试 |
| D19 | 推断面板（默认收起） | E2E 展开面板、看到标题 | ◐ 内容正确性未断言（同 D4） |
| D20 | 撤回至任意历史节点 | `engine` undoTo；E2E 撤回上一步 | ◐ **与实现不一致**：用户后改为“撤回上一步”（对话确认），`01-requirements.md` 未追加修订记录；需补文档变更 |
| D21 | 非自然叫必带 Alert | `expanded` Alert 断言；`system` MISSING_ALERT；E2E 角标 A | ✅（缺“自然叫无 Alert”的断言） |
| D22 | 成体系验证 | 本表 + 04-testing/04-testing-report | ◐ 多项未落地（见缺口） |
| D23 | 白名单默认管理员、后台维护 | `practice-server` access/settings；E2E 匿名受限；API `/api/admin/practice/settings` | ✗ 后台“站点设置”维护页面未实现，无 E2E |
| D24 | 首发只上 stg、验收后 prod | 无 | ✗ 未部署、未在 stg 跑 E2E |
| D25 | 核心能力独立可复用包 | 7 个 workspace 包、81 用例、各自 typecheck | ◐ 缺包依赖边界/不依赖宿主框架的自动检查 |
| D26 | 逐功能自测 | 每轮切片自测记录、测试报告 | ◐ 前几轮缺报告；本轮起按 TDD 补 |
| D27 | 智能分析（冲突/覆盖/反例）+ Z3 | `system` 结构校验；`bench` gap-report | ✗ 无采样反例/不可达分析/Z3 |
| D28 | 发牌器 ≥ redeal | `deal` + `redeal-parity` + CLI/练习条件：Shape 代数、SmartStack、predeal、DD、`dd_all_tricks`、脚本生命周期、Redeal 手牌指标 | ◐ 分布对照仍是三组 5000 副；脚本是 JS。能力说明见 `18-deal-capability.md` |
| D29 | 实用形式化（性质/差分/采样/Z3） | 基础确定性测试 | ✗ 属性测试/差分测试/Z3 均未做 |
| D30 | LLM 可选增强层 | 无 | ✗ 阶段 2 |
| D31 | 「完整」= 清单内全可达情境有规则 | `coverage-families` / `auction-replay`；自对弈 fallback 0 | ◐ 2/1GF 清单未逐条确认；黄金覆盖仍低 |
| D32 | 规则森林/共享子树/规范状态键/特异性/冲突 | `system` 特异性排序、歧义检测、stateKey/digest、共享子树校验 | ◐ 共享子树参数化角色绑定未实现 |
| D33 | 对齐并超过 BridgeBidder 特性 | when/requires、establishes、Alert、fallback、语料门禁 | ◐ 配对 par/错叫统计未做 |
| D34 | 质量目标 ≥ BridgeBidder | v34：无敌手/有敌手 × 固定 200 / 独立 200 / 验证 400，正式配对均 `equalOrBetter` | ◐ 六组都还不是 `superior`；详见 `16-bench-report.md` 与 `19-bid-capability.md` |
| D35 | 三层裁决（硬/软拟合/仲裁） | 硬匹配与冲突有测试；软分仅展示 | ✗ 软分 <0.9 即落 fallback，solver/sampler 未接（P0-1） |
| D36 | 发牌器质量目标 | `bridge-deal/tests/redeal-parity.test.ts` 与 Redeal 15-17 均型分布对照 | ◐ 仅一组约束；未做全矩阵卡方 |
| D37 | 路径/版本/白名单入口/undiscussed | `/practice` `/systems`、版本递增、undiscussed 标签 | ◐ `/resources`、后台白名单页未做 |
| D38 | 外测对照（不拷文件） | `scripts/fetch-bb-corpus.mjs`（`.cache`）、`analyze:gaps`、`analyze:baseline` | ◐ 未接门禁；BridgeBidder 自身基线未跑；redeal 未做 |
| D39 | 测试更健壮（属性/变异/模糊/覆盖率/性能预算） | 仅少量确定性与“fast enough”测试 + baseline 性能快照 | ✗ 覆盖率/变异/属性/模糊均未做 |
| D40 | 引擎参数可配 + 调参 | `EngineConfig`、`practice-server` settings 校验 | ◐ `tune-engine` 与默认值标定未做 |
| D41 | Z3 正式集成 | 无 | ✗ 未开始 |

## 4. 审计结论（按影响排序）

1. **需求→测试严重不对齐的部分**：D5/D31/D33/D34/D35（规则质量与三层裁决）、D9（可视化编辑）、D12（游客记录）、D18/D13（记录回放）、D27/D41（分析/Z3）、D23/D24（后台白名单页、stg 验收）。这些在后续迭代必须有对应测试才算完成。
2. **文档与实现不一致需先修**：D20（撤回改为上一步）、`F-017` 仍停留在“首批切片”、`04-testing-report.md` 中部分旧数字（R3/R4 已追加，保留历史但需注明基线）。
3. **测试结构性问题**：E2E 全部依赖管理员密码、无匿名/普通用户/待审核用户的完整权限矩阵；大量核心单测未标注需求编号（本轮起强制）。

## 5. 下一轮大重整（M1→M2）测试先行清单（TDD 顺序）

> 实现前先把这些用例写成失败状态（或用例名标注 `需求：D5/D31/D32/D33/D34/D35`），再动实现。

| 顺序 | 测试文件（新增/扩展） | 用例（先写） | 对应需求 |
| --- | --- | --- | --- |
| 1 | `bridge-system/tests/facts-v2.test.ts` | `my_last_call`/`my_suit`/`partner_opened_suit`/`partner_first_suit`/`opp_suit`/`opp_last_call`/`highest_bid`；`my_role` 保持兼容并补 `phase`；每种事实的边界（前导 Pass、争叫、NT 开叫） | D4/D32 |
| 2 | `bridge-system/tests/state-v2.test.ts` | 精确状态优先于后缀通用状态；state `when` 守卫过滤；同特异性按 `state.priority` 决出；守卫+优先级仍并列时仍抛 `AmbiguousContextError`；`resolveContext` 返回匹配 trace | D11/D32 |
| 3 | `bridge-system/tests/action-rules.test.ts` | `raise(partner_suit, level)`、`bid(suit=unbid, level=cheapest)`、`cue`、`cheapest`；非法/无合法叫品时排除并给原因；`explain` 占位符渲染；action 规则不可带 `children`（校验报错）；与具体 `call` 规则互斥 | D7/D33 |
| 4 | `bridge-system/tests/validate-v2.test.ts` | 新检查：`CONVENTION_NO_ALTERNATIVE`、`AMBIGUOUS_STATE_OVERLAP`、`ACTION_INVALID`、`MISSING_COVERAGE`；正反例 | D27/D33 |
| 5 | `bridge-engine/tests/ladder.test.ts` | 无硬匹配时：无候选 → fallback；有软候选但低于 fastThreshold → **选最高软分并标 `soft+degraded`（不再 fallback）**；≥fastThreshold → soft；有 solver/sampler（假实现）→ `arbitrated` 且记录 trace；仲裁超时/失败降级回软分最高；冲突仍报错 | D35/D40 |
| 6 | `bridge-bench/tests/autogolden.test.ts` | 按 `requires` 生成正例手牌（固定种子）；精确状态可反推 auction 前缀；命中规则 id 与预期一致；跳过不可生成/后缀状态并报告 | D5/D22 |
| 7 | `bridge-bench/tests/gate.test.ts` | `gap-gate.json` 阈值解析；超阈值返回非 0；基线对比容差 | D22/D38 |
| 8 | `bridge-deal` 属性测试（`fast-check` 或自写生成器） | 任意合法 DealSpec 生成的牌满足约束且四手各 13 张；同种子复现；无解必抛且带解释 | D28/D29/D39 |
| 9 | `bridge-engine` 属性测试 | 任意合法历史：`chooseBid` 只返回合法叫品；同输入同输出（确定性）；候选唯一 selected；冲突不静默 | D7/D39 |

## 6. 本轮已补的对应测试

- `packages/bridge-bench/tests/baseline.test.ts`（2 例）：基线快照采集、快照 diff（对应 D22/D34/D39）。
- 现有 e2e/单测在后续改动时逐一补“需求编号”注释（不一次性大改，避免噪声提交）。

## 7. 2027-01-01 外部审阅复核与补充（对应 `10-capability-baseline.md`）

复核确认的缺陷（均由我方独立复测）及其缺失测试：

| 缺陷 | 影响需求 | 现状测试缺口 | 新测试（TDD 先写） |
| --- | --- | --- | --- |
| 6 条非法规则（comp_1nt_2d/2h/2s） | D5 / D31 | 无「规则合法性」静态检查 | `bridge-system/tests/rule-legality.test.ts` |
| `chooseBid` 不过滤 legalCalls、`autoCall` 绕过校验；300 副 fuzz 9 副非法(3.0%) / 2 次冲突崩溃 | D7 / D35 | 只有单点单测，无会话级 fuzz/合法性不变量 | `bridge-engine/tests/legality.test.ts` |
| 同状态同优先级冲突 12 对/5 状态（弱二 5-5 必崩） | D7 / D32 | 无「同优先级可同时满足」反例测试 | `tests/expanded.test.ts` 增 5-5、requiring 反例 |
| 多分支状态规则缺 `partner_last_call` 守卫（`rebid_1d_2x` 同伴 2H 后给 2D；不是敌我归属问题） | D4 / D32 | 缺分支守卫测试与静态检查 | `tests/expanded.test.ts` 对照 + `rule-legality` 静态检查 |
| 禁用约定 57 条无同叫品替代 | D8 / D31 | 无 `CONVENTION_NO_ALTERNATIVE` 校验 | `bridge-system/tests/validate-v2.test.ts` |
| 黄金只覆盖 18/876 规则 | D5 / D22 | 无覆盖率门槛/自动黄金 | `autogolden` 测试 + gate |
| `preferBalanced` 死配置 | D28 | 无行为测试 | `bridge-deal/tests/deal.test.ts` |
| 推理 `applyInference` 归属靠猜测、无 GF 不变量 | D4 / D20 | 无知识分桶/GF 不变量测试 | `bridge-engine/tests/inference.test.ts` |

相关条目（`10-capability-baseline.md`）：D33/D34/D35 对应清单 BB-06/16/17/18/19/22/26/29/30；D28/D36 对应 RD-01~17。

## 8. Step 0 止血完成（2027-01-01）

新增/更新的需求对应测试：

| 测试文件 | 用例数 | 对应需求 |
| --- | --- | --- |
| `packages/bridge-system/tests/rule-legality.test.ts` | 4 | D5 / D31 / D7（静态规则合法性 L0）+ 内置体系 0 非法 |
| `packages/bridge-system/tests/system.test.ts` | +1 | D32（when 数组匹配修复） |
| `packages/bridge-engine/tests/legality.test.ts` | 2 | D7 / D35（合法性过滤 + 300 副 fuzz 非法 0/冲突 0） |
| `packages/bridge-engine/tests/inference.test.ts` | 3 | D4 / D18 / D35（shows/denies 分桶、显式 deny、GF 不被 Pass 掉） |
| `packages/bridge-engine/tests/expanded.test.ts` | +2 | D7 / D32（弱二 5-5 确定叫品；rebid 分支守卫） |
| `packages/bridge-deal/tests/deal.test.ts` | +1 | D28（preferBalanced 死配置移除） |

覆盖状态修正：D7/D35 的“引擎无合法性防线/冲突”缺口已关闭（fuzz 实测非法 0、errors 0）；D32 的“敌我混淆”改述为“多分支守卫缺失”，静态 `RULE_CALL_ILLEGAL` 与引擎 legalCalls 已防；D4/D18 推理分桶有测试但仍缺 UI 推断内容级断言；D5/D31 规则覆盖缺口未变（M2/M3）。



## 9. M1/M2 新增测试映射（2027-01-01，v23）

| 需求 | 测试文件（新增/更新） | 覆盖点 |
| --- | --- | --- |
| D5 叫牌推理 / facts | `bridge-system/tests/facts-v2.test.ts` | 20+ facts 字段、NT/X/XX、when(all/any/not/convention) |
| D5/D31 状态寻址 | `bridge-system/tests/state-v2.test.ts` | anchored>suffix、state.when、priority、并列报错、alternatives/trace、未知键拒载 |
| D5/D31-D33 action DSL | `bridge-engine/tests/action-rules.test.ts` | raise/bid(unbid/literal)/cue/cheapest、占位符、stage=action 排除、解析失败不抛异常 |
| D22/D31 校验 v2 | `bridge-system/tests/validate-v2.test.ts` | UNKNOWN_FACT_KEY / ACTION_INVALID / ACTION_CHILDREN_UNSUPPORTED / CONVENTION_NO_ALTERNATIVE / POTENTIAL_STATE_AMBIGUITY |
| D5/D32 裁决分层 | `bridge-engine/tests/ladder.test.ts` | soft 降级、degradeToSoft=false、hard 优先、arbitrated 推翻/不显著/超时、无端口保持 soft |
| D22 黄金 prefix | `bridge-bench/tests/golden-prefix.test.ts` | prefix 合法/非法、legacy 行为、stopAfter |
| D22/D34 门禁 | 同上（gate 用例） | 指标拍平、min/max、缺失指标、超限 |
| D22/D33 生成器 | `bridge-system/tests/generator.test.ts` | 幂等、validateSystem 0 error、内置体系 v36 |
| D22 内置体系警告 | `bridge-system/tests/validate-v2.test.ts` | 子状态「或」牌型不误报；内置 2/1 警告为 0 |
| D34 超级接受续叫 | `bridge-engine/tests/d34-continuations.test.ts` | 1NT 转移后 3♥ 超级接受，弱牌 Pass、8 点以上进局 |
| D22/D32 形式化 L1 | `bridge-bench/tests/formal.test.ts` | 冲突反例手牌（13 张）、不相交不误报、unsat、不可建模保守跳过、exhaustive 缺口反例 |
| D5 用户实测 bug | `bridge-bench/tests/golden-prefix.test.ts`（prefix-1h-2c-2h-3h） | 1♥-2♣-2♥-3♥ 有定义且 hard；逼局不 Pass |
| D34 指标基线 | `baselines/baseline-v23.json` + `baseline-diff v22 v23` | 见 `04-testing-report §13.3` |

**既有测试调整**：`bridge-engine/tests/engine.test.ts` fallback 测试改用最小体系（内置体系由 `gen_any` 显式兜底）；`bridge-system/tests/system.test.ts` 未知深度序列由 `null` 改为 `gen_any`；`bridge-bench/golden/two-over-one-gf/smoke.json` 中显式兜底步 ruleId/mode 改为 `r_gen_any_pass`/hard；`expanded.test.ts` 逆叫手牌维持 2♠ 语义由“16+ 非均型 4+ 张另一高花”定义。


## 10. 第二次收尾新增测试（2027-01-01）
| 需求 | 测试 | 覆盖 |
| --- | --- | --- |
| D5/D31 4NT 关键张问叫 | `bridge-engine/tests/keycard.test.ts`（6） | 8 点 Stayman 2♥ 后 4NT=Blackwood/RKCB；完整会话 1NT-2C-2H-4NT-5D-5H（不被 Pass）；RKCB 1430 答叫；落位按约定将牌 |
| D5 语义推断 | 同上 + `semantics.ts` | inferCallSemantics 4NT/定量/扣叫/新花/加叫/加倍；semanticKeycardReply 无规则回退；inferCallMeaning 供 UI |
| D22/D32/D34 全流程 DD 对照 | `bridge-bench/tests/flow.test.ts`（5） | PAR 字符串解析、计分/IMP、汇总指标、固定 16 副牌集完整性、真实 bridge-dds 4×5 表+PAR+全流程 |
| 回归 | `golden-prefix.test.ts`（3）等原有测试 | 全部保持通过；BB/自对弈/黄金基线更新在 `baseline-v23.json`，在 `04-testing-report.md §14` 记录 |


## 11. 第三批测试映射（2027-01-01，v24）

| 需求/反馈 | 测试（新增/更新） | 覆盖点 |
| --- | --- | --- |
| D5/D31 1m-1M-1NT 续叫 | `bridge-engine/tests/continuation.test.ts` | checkback_1nt 状态路由；2M/3M/4M/2NT/3NT 定义；17 点 5♥ 选 3NT；2♥ 有定义但不满足；1C-1S 同族 |
| D5 2C 强开叫 4NT/答叫/落位 | `continuation.test.ts` | 4S 后 4NT 为 Blackwood/RKCB 并带 Alert；5C 答叫；6S 止叫；N 必须 Pass、不得 6NT；问叫生命周期 |
| D5 GF 局面 Pass 预校验 | `continuation.test.ts` | action 失败候选 placeholder，不污染 Pass；Pass 是硬命中候选 |
| D5/D31 负加倍/重开叫加倍 | `continuation.test.ts` | 1C-1D-X-P / 1C-1S-X-P 开叫人不 Pass；1D-1H-P-P-X-P 应叫人逃叫 |
| D5/D31 对方加叫后争叫 | `continuation.test.ts` | 1S-P-2S → 3H |
| D22 约定默认与文案 | `continuation.test.ts`、`expanded.test.ts` | Jacoby 默认启用且描述不是问叫；默认 10 项启用；双路重询受开关门控 |
| D22/D32 全流程双场景 | `bridge-bench/tests/flow.test.ts` | 200 副固定牌集；无对手 EW 自动 Pass；有敌手 EW 引擎；PAR/IMP/汇总字段；真实 DDS |
| D34 牌型类别基准 | `scripts/deal-class-bench.ts` + `baselines/deal-class-bench.json` | 6 类 38 模板 ×100 副：发牌合法/约束满足/双场景叫牌到结束/错误与 fallback 统计 |
| BB 对照 | `13-bb-parity-analysis.md` + `baseline-v24.json` | 261 contexts/1506 rules vs 203 states/1061 rules；377→378/557；差距归因 |
| UI：发牌级联/分析模式/抽屉/校验/学习模式/PAR | E2E `tests-e2e/practice.test.mjs`、`tests-e2e/systems.test.mjs` | 级联选择、DdPanel 点击进入 PracticeAnalysis、推断抽屉、validation-panel、system-guide、ParCard 读法 |

## 12. v27 同伴读牌（2027-01-02）
| 需求 | 测试 | 覆盖点 |
| --- | --- | --- |
| D4/D19 同伴只按叫品含义理解 | `inference.test.ts` | 用户 10 点叫 2C 后 shows 仍为 13+，开叫人按 2/1 逼局续叫；用户 3 张黑桃开叫 1S 后同伴仍按 1S 应叫 |
| D4/D31 标准 2/1 = 13+ | `continuation.test.ts`、`generator.test.ts` | 11 条标准 2/1 requires/shows 为 13+；13 点硬命中；12 点不硬命中；用户偏低点仍按 2/1 传播 |
| D4 用户叫品写入 shows | `engine.test.ts` | 用户 1NT 后 2C Stayman 写入 shows，不再是 0 |

## 13. v31 规则编辑与叫牌续叫（2027-01-02）
| 需求 | 测试 | 覆盖点 |
| --- | --- | --- |
| D9/D10/D37 可视化改具体规则并在练习生效 | E2E `tests-e2e/systems.test.mjs` | 管理员改 1NT 应叫规则、保存新版本、同一练习页重发后 1NT→1♠，保存记录版本等于新版本 |
| D34 续叫不在低阶停叫 | `coverage-families.test.ts` | 1NT 遭争叫后六张高花邀局并由开叫人接受；5 张高花强牌不软跳 4S；邀请、竞争再叫、扣叫后进局 |
| D34 配对不劣于 BB | `scripts/bench-bridgebidder.ts` | v34：无敌手/有敌手 × 200+200+400 均 `equalOrBetter`，均未 `superior`。测试集汇总见 `16-bench-report.md` |
| D34 续叫缺口 | `packages/bridge-engine/tests/d34-continuations.test.ts` | 3♥ 邀请 6-7 点 Pass；RKCB 5♥ 后梅花约定叫 6♣；1♣-1♥-1♠ 后 8 张红心再叫红心 |
| D5/D31 逆叫后续与人话原因 | `continuation.test.ts`、`facts-v2.test.ts` | `1♣-1♠-2♥` 后有 `3♦` 第四花色且不 Pass；when 失败原因写「你上一口叫品」「开叫方」 |

## 14. v44 一阶开叫 12+（2027-01-02）
| 需求 | 测试 | 覆盖点 |
| --- | --- | --- |
| D4/D31 一阶开叫门槛 | `bridge-system/tests/generator.test.ts` | 1♣/1♦/1♥/1♠/1♥长套/1♦4432 requires 与 shows 的 hcp 最低为 12，explain 为 12-21；r_open_pass 为 0-11 |
| D4/D31 开叫 12+ 行为 | `bridge-engine/tests/continuation.test.ts` | 11 点 5 张黑桃 Pass（含第四家），12 点开叫 1♠ 且 shows 12+ |
| D4/D19 同伴读牌 | `bridge-engine/tests/continuation.test.ts` | 用户 11 点开叫 1♠ 仍按 12+ 含义向同伴传播（outside-rule） |
| D22 黄金样例 | `bridge-bench/golden/.../smoke.json` | open-1h-limit-raise 换成 12 点开叫手牌并更新后续 |

## 15. 体系模块页面可用性优化（2027-01-02）
| 需求 | 测试 | 覆盖点 |
| --- | --- | --- |
| D9/D10/D11/D37 体系浏览与编辑 | `tests-e2e/systems.test.mjs` | 详情页标签页（规则森林 / 约定叫开关）、规则卡默认紧凑与展开、路径图默认收起/展开/收起、约定叫页签内查看定义与开关、移动端局面下拉切换局面、窄屏无横向溢出、体系库搜索与卡片 |
