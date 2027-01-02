---
id: PD-001-13
title: D-001 · 13 BridgeBidder 推理逻辑对照与超集差距分析
status: active
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 13 BridgeBidder 推理逻辑对照（为什么它“没问题”、我们为什么有问题）

## 1. 对照对象与规模（实际克隆源码核对，2027-01-01）

源码缓存：`.cache/bb-corpus/bridgebidder`（`git clone --depth 1 https://github.com/eyalbenzvi/BridgeBidder.git`，不入库）。
体系文件 `src/bridgebidder/systems/two_over_one.yaml` 实测：**261 个 contexts / 1506 条规则**。
我们的 `two-over-one-gf.json`（v24）：**197 主状态 + 6 共享状态 / 1061 条规则 / 14 项约定**。

| 维度 | BridgeBidder | 我们（v24） | 结论 |
| --- | --- | --- | --- |
| 体系规模 | 261 contexts / 1506 rules | 203 states / 1061 rules | 覆盖面积少约 1/3 |
| 上下文匹配 | 锚定 > 开放前缀 `...`，同分按文件 order | 锚定 > 后缀，特异性分数，同分抛 `AmbiguousContextError` | 机制等价；我们更严格（静态拦截潜在歧义） |
| 推理入口 | `prepare_decision` 同时服务 choose / explain / replay，带缓存 | `chooseBid` 与 `buildUserDecision` 分离，本轮才让用户决策也传 `sideState` | **本轮前确实没对齐**（用户手动叫牌看不到 GF/agreed_suit） |
| 负面推理 | 每个 call 的 `skipped_rules` 按优先级取反（strong/soft），只对己方体系 | chosen rule 的 `derivedDenies` 仅取同状态更高优先级且带 shows 的规则（上限 8） | 我们偏弱，跨状态/软否定未对齐 |
| 未定义叫品 | **代码 fallback 层**：加叫、新花（至 3 阶）、无将（1–3 阶）、技术性加倍、GF 不下 Pass | v23 前直接 Pass；v23 用 `gen_any` 显式 Pass 接住；v24 补了一批自然/竞争状态 | **根因之一：BB 的 fallback 是“有意义的桥牌候选”，我们之前是“Pass”** |
| 采样 | `sample_consistent_deals`：伙伴每个叫品用引擎回放校验（自动带上正/负推理） | `dealConstrained` 按约束独立发牌 | 我们未实现“叫牌一致采样” |
| 仲裁 | `arbitrate`：fast path 不确定时，采样 + 四个席 fast-path rollout + DD/IMP，统计显著才推翻 | `chooseBidAsync` 有接口与测试，但 **UI/自对弈没注入 solver/sampler**，线上等价于未启用 | 未对齐 |
| 自对弈/评测 | 557 条测试是**围绕自己 261 contexts 写的单步期望**（`expect.call/calls`），不是全流程完备性证明 | 我们把 557 当外部语料跑单步；v24 67.9% | 不能拿“BB 通过自己的测试”证明“BB 没 bug” |

## 2. 为什么 BB 的 557 场景“没有问题”

1. **测试集是它自己体系的回归集**：557 个场景按 `two_over_one.yaml` 的 261 个 contexts 编写，期望通常是 `calls: [a, b]` 可接受集合（`expect.calls`），不是完整最终定约。
2. **BB 也有 `is_undiscussed_fallback`**：`api.py` / `readme` 明确把未讨论局面标成 fallback；它不是“所有局面都有精确定义”，而是**未定义时 code fallback 给出合理自然叫牌**。
3. **BB 的结构化上下文比我们多**：如 `1$m - P - 1$M - P - 1NT - P - ?`（1m-1M-1NT 后续）、`1$m - (P|bid<1$M) - 1$M - bid<2$M - ?` 等模板化上下文在 YAML 里都有；我们的 `checkback_1nt` 只有 3 条重询规则，本轮前没有 2M/3M/4M/2NT/3NT 自然续叫（用户截图就是这个）。
4. **BB 的 `buildUserDecision` 不存在**：它没有“玩家手动叫牌 vs 引擎叫牌”两条路径；我们之前两条路径状态推导不一致，玩家一叫就丢 GF/agreed_suit，导致 2C 强开叫后续乱。
5. **BB 的 `decision.py` 有 `pass_forbidden` 与 `quiet` 逻辑**：GF 不能 Pass、己方持有定约且无逼叫时不发明加叫；我们只有 `gen_gf` 一条通用后缀，4NT 后还会被 `gen_gf_cheapest` 影响。

**结论：不是“人家实现得好 vs 我们实现得差”这么简单——BB 的体系/推理/fallback/采样/仲裁是一整套对齐的；我们之前只对齐了“规则森林 + 软拟合”的骨架，用户路径、fallback 语义、约定生命周期、竞争后续都没对齐。**

## 3. 我们离“超集”差多少（v24 实测）

- BB 557 场景默认：**378/557 = 67.9%**（全约定 381/557 = 68.4%；errors 0）；距离 75% 还差约 40 例。
- 失败归因：`NO_RULE_FOR_ACCEPTED 151`、`CONVENTION_DISABLED 11`、`PRIORITY_BEAT 16`、`SOFT_CHOSEN 1`。
- 151 例绝大多数被 `gen_any` 的显式 Pass 接住，是**各种组合/竞争第二轮序列**（如 `3H-X-4H-?`、`1D-1S-P-2H-?`、`1H-P-1S-P-2H-?` 等），说明我们的状态数（203）与 BB（261）仍有 58 个上下文差距，且缺少 BB 式的自然 fallback。
- 全流程 200 副×双场景（`flow-report-v24.json`）：PAR 命中仍仅 3.5%，有敌手场景仍有 22 个加倍定约；这是“竞争叫牌/惩罚加倍/成局满贯判断”体系统治力不足，不是补 1–2 条规则能解决。

## 4. 本轮已对齐/修复（都有测试）

| 问题 | 修复 | 测试 |
| --- | --- | --- |
| 用户手动叫牌丢失 GF/agreed_suit | `buildUserDecision` 也走 `sideStateOf` + `resolveContext` | `continuation.test.ts` 2C 强开叫用例、Pass 占位用例 |
| 4NT 在 4S 后只是自然叫 / 2C 后续乱 | `gen_gf` 增加 RKCB/Blackwood 4NT 规则（agreed_suit 或伙伴高花）；问叫答叫后清除 pending；问叫方再叫清除旧问叫 | 同上 |
| 未解析 action 候选伪装成 Pass 污染预校验 | action 解析移到 `when` 之后；失败候选 `placeholder:true`，UI 预校验/候选列表过滤 | 同上 |
| 1m-1M-1NT 后续只有重询 | `checkback_1nt` 增加 2M 止叫 / 3M 邀请 / 4M 进局 / 2NT 邀请 / 3NT / 2♠自然 / Pass；双路重询规则受 `convention_enabled` 门控 | `continuation.test.ts` 4 用例 |
| 负加倍/重开叫加倍被 Pass 掉成 1Dx/1Sx | 新增 `gen_after_negx`、`gen_after_reopen_x` | `continuation.test.ts` 2 用例 |
| 对方加叫后第四家无争叫 | 新增 `gen_opp_raise` | `continuation.test.ts` 1 用例 |
| 1NT 争叫后双高花 6-5 运行时冲突 | `r_oc_1nt_2s_6` 172 / `r_oc_1nt_2h_6` 171 | 38×100 牌型基准（`s-two-suited-sh` 修复前 1 例冲突，修复后 0） |
| Jacoby 2NT 默认关闭且描述成“问叫” | 默认启用；描述改为“约定性进局加叫（4+ 将牌、13+ 点）” | `continuation.test.ts`、`expanded.test.ts` |
| “后续可用双路重询”写死在 1NT 再叫 | 文案移除；重询规则按约定开关启用/禁用 | `expanded.test.ts` |

## 5. 下一步（按差距从大到小，不再“打补丁”）

1. **上下文补齐**：按 BB 261 contexts 语义映射成我们的状态模板（余约 58 个 context），优先竞争/再叫/约定后续；用 `analyze:gaps` 的 NO_RULE 列表和 38×100 牌型基准做回归。
2. **代码 fallback 层**：把 `gen_any` Pass 换成 BB 式有意义的自然 fallback（加叫/新花/无将/加倍/逼局纪律），`isUndiscussed` 标记；不再靠 151 条 `gen_any` 掩盖。
3. **负面推理对齐**：从 chosen 规则扩到同状态全部更高优先级 skipped rules 的 `not(requires)`（做软/强分层，控制 8 条上限）；解释/choose 同源。
4. **采样与仲裁**：实现叫牌一致采样（伙伴回放校验），把 `chooseBidAsync` + solver/sampler 接入自对弈与评测；这是把全流程 PAR 从 3.5% 拉起来的必要条件。
5. **全流程指标**：先攻有敌手加倍/惩罚与满贯判断；门禁阈值分阶段 75% → 85% → 90%，全流程 PAR 单独建阈值。


## 6. v25–v26 更新：四个机制已落地（不再是“没有”）

- **负向推理**：`chooseBid` 对同 context 所有 `when` 成立、优先级更高、被跳过的规则取 `negate(requires)` 写入 `derivedDenies` + knowledge（无 requires 用 shows；`soft`/`off` 支持；上限 16）。测试 `bb-parity.test.ts`。
- **代码级自然 fallback**：新增 `packages/bridge-engine/src/fallbacks.ts`；删除体系 `gen_any`，未覆盖局面真实走 fallback（加叫分档/新花/无将/GF 落位/quiet）。测试 `bb-parity.test.ts`、`ladder.test.ts`；黄金 smoke 已按 fallback 实际输出更新。
- **叫牌一致采样**：`sampleConsistentDeals` + `createAuctionConsistentSampler`（`bridge-engine/src/index.ts`）：固定我手，搭档叫品由引擎从头 replay 复现，成功后接受；`degradeToSoft:false` 保证严格复现。测试 `bb-parity.test.ts`。
- **DD+IMP 仲裁**：`chooseBidAsync` 用真实 `bridge-dds` + 一致采样跑通（`bridge-bench/tests/arbitration-integration.test.ts`）。**仍未接入 UI/同步自对弈**，属 P1 遗留。
- **v26 实测**：BB 384/557=68.9%（全约定 69.5%，errors 0）；自对弈 fallback 844/1305=64.7%（规则覆盖不足的真实信号）；黄金 6/6；workspace 167 全绿。
- 剩余差距与交接见 `15-handoff.md`（BB 261 contexts vs 我们 203；133 NO_STATE；SmartStack/Python 脚本/打牌实战等）。
