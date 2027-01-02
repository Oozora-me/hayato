---
id: PD-001-08
title: D-001 · 08 下一轮大重整设计（M1 门禁 + M2 状态模型 v2 / facts v2 / 裁决修正）
status: draft
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 08 下一轮大重整设计（M1 + M2）

> 目的：把“下一轮大重整”做成**一次可执行、可验收**的工程，而不是边做边改主意。本文固定：基线数据、验收门槛、数据模型、算法、迁移顺序、测试先行清单、风险与回滚。
> 配套：`07-rule-coverage-plan.md`（为什么改）、`09-test-traceability.md`（需求↔测试）、`baselines/baseline-v21.json`（基线快照）。

## 0. 本轮范围

**做（M1 + M2 + P0-1）**：
1. 引擎事实层 `facts v2`（补齐角色/花色/对手/全局事实）。
2. 状态寻址 v2：状态守卫 `when` + `priority` + 通用后缀状态（解决 `NO_STATE` 65%）。
3. 规则上下文动作 `action`（加叫同伴套 / 最便宜叫品 / 扣叫 等，解决“只能写死叫品”）。
4. 裁决降级修正：软拟合候选不再直接落 fallback；仲裁接口定型（solver/sampler 真实仲裁归 M4，本轮只做降级与可注入测试）。
5. 约定叫关闭的自然替代机制 + `validateSystem` 语义检查。
6. 自动黄金生成器 + 黄金 runner 支持 `prefix`（中途局面）。
7. `gap-gate` 门禁 + 基线对比；规则生成器从 `tmp/build-system*.py` 迁入仓库脚本。
8. 2/1GF 规则 v22：用通用状态/动作/家族模板把 BB 通过率与 fallback 拉到门槛。

**不做（明确排除，避免一轮失控）**：简单精确体系（M3）、LLM（阶段 2）、Z3（阶段 3/M4）、可视化编辑器、Redeal 对拍、UI 改版、记录回放页、stg 部署（验收后单独走发布流程）。

## 0.1 Step 0 止血（2027-01-01 已完成并验证；原为 M1 前置）

| # | 已核实缺陷（证据） | 改法 | 先写的失败测试（TDD） |
| --- | --- | --- | --- |
| 0-1 | 6 条规则叫品低于状态最高叫：`comp_1nt_2d/2h/2s` 的 `2C/2D/2H`（静态审计确认） | 删除/重写为合法叫品（如扣叫/加倍/Pass 或合法新花） | `bridge-system/tests/rule-legality.test.ts`：精确状态规则静态叫品必须 > pattern 最高叫 |
| 0-2 | `chooseBid` 不过滤 `legalCalls`；`autoCall` 绕过 `apply` 校验（读码 + 独立 fuzz：300 副 9 副非法=3.0%、2 次冲突崩溃） | `chooseBid` 硬/软/仲裁候选一律先过 `legalCalls`；非法规则退款并记候选排除（stage 新增 `'legality'`）；`autoCall` 复用 `apply` 校验 | `bridge-engine/tests/legality.test.ts`：任意决策 ∈ legalCalls；300 副 fuzz 非法 0；非法输入不写 session |
| 0-3 | 同状态同优先级冲突：弱二新花 3 条 priority 165，5-5 双套必抛 `SystemConflictError`（静态 12 对/5 状态；fuzz 2 次） | 弱二新花合并为一条 `action: bid(suit=...)`（或约定 3♣ 接力）并给出优先级；所有同优先级别名规则补 when/requires 互斥 | `bridge-engine/tests/expanded.test.ts` 增 5-5 用例：确定叫品、不抛错 |
| 0-4 | **多分支状态规则未按 `partner_last_call` 守卫**（不是“敌我不分”：anchored pattern 的 token 相对座位固定，`(2C|2H|2S)` 即同伴 2/1 应叫的不同分支）：`rebid_1d_2x` 的 2D/2S/2NT/3NT/3D/4D 等规则对全部分支生效，同伴 2H/2S 后 2D 低于最高叫（fuzz deal 270 实测 `1D P 2H P -> 2D`）；另外 `weak2_cont_*_newsuit` 的 3D/3H 续叫也缺分支守卫（静态检查新发现） | 给所有“同伴 2/1 应叫”状态的每条规则补 `when: { partner_last_call: [...] }`（与 L0 静态合法性 + 运行时 legalCalls 过滤三重保障） | `bridge-engine/tests/expanded.test.ts`：`1D P 2H P` 不给 2D、`1D P 2C P` 均型低限 2NT |
| 0-5 | `preferBalanced` 死配置（仅校验/存储） | 接线（采样加权）或删除并记 ADR | `bridge-deal/tests/deal.test.ts`：先写期望（分布变化或明确拒绝） |
| 0-6 | 推理/知识写入：`applyInference` 靠 `strength` 猜测 show/deny 归属（代码注释自承不确定）；无 GF 不变量测试 | 决策输出显式区分 shows/denies 条目；`applyInference` 按条目类型写入；补单测 | `bridge-engine/tests/inference.test.ts`：知识库 shows/denies 分桶正确；GF 局面不会 Pass 出局 |

**Step 0 实测结果（2027-01-01）**：
- 新增测试：`bridge-system/tests/rule-legality.test.ts`（4）、`bridge-engine/tests/legality.test.ts`（2，含 300 副自对弈）、`inference.test.ts`（3）、`expanded.test.ts` +2（弱二 5-5、rebid 分支）、`deal.test.ts` +1（preferBalanced 移除）、`system.test.ts` +1（when 数组）；全部先红后绿。
- 静态合法性检查（`RULE_CALL_ILLEGAL`）实现并接入 `validateSystem`；修复 **6 条** comp_1nt 非法规则，并新发现/修复 **2 条**弱二续叫非法规则（`weak2_cont_2d_newsuit` 3D、`weak2_cont_2h_newsuit` 3H 缺分支守卫）。
- 合法性防线：`chooseBid` 硬/软候选先过 `legalCalls`（候选排除 stage=`legality`）；`autoCall` 复核并抛 `IllegalCallError`；`apply` 同用该错误。
- 冲突：弱二新花按 S>H>D>C 优先级；`rebid_1d_1m`、`rebid_1c_1m` 三组冲突拉开优先级；分支守卫补全；同状态同优先级不同叫品统计 **12 对 → 0 对**。
- `when` 数组匹配修复（`partner_last_call: ['2C','2H']` 以前走 JSON 全等永远不成立 → 改为 `inList`），新增测试覆盖。
- `preferBalanced` 死配置移除，显式拒绝并提示。
- 实测：独立 300 副 fuzz（与 `legality.test.ts` 不同种子）**2250+ 决策：非法 0、errors/冲突 0、soft 0**；`validate:systems` **6/6**；`validateSystem` errors 0 / warnings 18（CHILD_PATTERN_MISMATCH）；基线对比：BB 298/557（53.5%）与自对弈 fallback 都**不变**，自对弈 degraded 20→18；`workspace:test` 94 通过、站点 `npm test` 171 通过。基线快照另存 `baselines/baseline-v22.json`。
- 0-6 推理测试：show/显式 deny/派生 deny 分桶与 GF 不被 Pass 掉用例通过；**全策略 GF 不变量**仍归 M1 属性/不变量测试。
- 未做（按计划后续）：约定关闭替代（M2/M3）、代码层分支守卫静态告警 `BRANCH_GUARD_GAP`（L2 场景审计，M1）、Z3 冲突/gap（M1）。

Step 0 验收：新增测试先红后绿；300 副 fuzz 非法叫牌 **0**、冲突崩溃 **0**、fallback 率不劣化；BB 557 通过率不下降（允许小波动，用 baseline-diff 看）。这是最小改动止血，不改变 08 下面的目标架构。

## 1. 基线（`baselines/baseline-v21.json`，2027-01-01 实测）

| 指标 | 基线值 |
| --- | --- |
| 体系 | `two-over-one-gf` v21：173 主状态 + 6 共享状态 / 876 规则 / 13 约定叫（默认开 8） |
| 黄金集 | 6/6 通过；40 步（hard 20 / fallback 20）；覆盖 18 / 876 规则；未覆盖 858 |
| BridgeBidder 557（默认） | 通过 **298（53.5%）**，fallback **277（49.7%）**，错误 0；模式分布 `hard 280 / fallback 277 / soft 0 / arbitrated 0`；degraded 4 |
| BridgeBidder 557（全约定叫） | 通过 310（55.7%），fallback 262（47.0%） |
| 失败归因 | NO_STATE 169（65%）、PRIORITY_BEAT 37、NO_RULE_FOR_ACCEPTED 25、CONVENTION_DISABLED 17、REQUIRES_OR_WHEN_EXCLUDED 11 |
| 自对弈 120 副 | 855 叫品：hard 418 / fallback 437（51.1%），无状态 350（占 fallback 80.1%），soft 0，degraded 20 |
| 性能 | `loadSystem` 6.4ms、`chooseBid` 0.25ms、约束发牌 0.56ms（平均 10 次尝试） |

**关键观察**：两个语料里 `soft`/`arbitrated` 出现次数都是 **0** —— 软拟合从未真正裁决（与 `07` P0-1 判断一致），`degraded` 只发生在随后落 fallback 的路径上。

## 2. 验收门槛（M2 DoD，全部量化）

| 指标 | 目标 | 度量命令 |
| --- | --- | --- |
| BridgeBidder 默认通过率 | **≥ 75%**（≥ 418/557） | `npm run analyze:baseline` |
| BridgeBidder 全约定叫通过率 | ≥ 78% | 同上 |
| BridgeBidder fallback 率 | **≤ 20%**；errors = 0；`soft/arbitrated` 模式出现 > 0 | 同上（`bridgeBidder.modeCounts`） |
| 自对弈 fallback 率 | **≤ 10%**；无状态占 fallback **≤ 5%**；errors = 0 | 同上 |
| 黄金集 | 现有 6 例全过；`golden.modeCounts.fallback = 0`；自动黄金覆盖 ≥ 80% 的“可直接反推前缀”的规则（当前 18/876） | `npm run validate:systems` + `autogolden` 报告 |
| 既有测试 | `npm test`、`workspace:test`、E2E 7 例全过；不回归 | 各命令 |
| 性能 | `chooseBid` ≤ 1ms、`loadSystem` ≤ 20ms、约束发牌不退化 > 2× | 基线 diff |
| 正确性防线 | 300 副自对弈 fuzz：非法叫牌 0、SystemConflictError 0；全部决策合法且 Session 校验一致 | `tests/legality` + fuzz 脚本（Step 0） |
| 文档 | `04-testing-report.md` 记录前后 diff；`09-test-traceability.md` 勾掉 D5/D31–D35 缺口；F-017 迭代记录更新 | 人工 |

## 3. 数据模型变更（全部**可选字段**，旧体系/旧测试保持有效）

### 3.1 `CallFacts` v2（`bridge-system/src/types.ts` + `facts.ts`）

保留现有字段与语义（`my_role` 仍为粗粒度：`opener/responder/overcaller/advancer/rebidder`，历史规则不破），**新增**：

| 字段 | 类型 | 语义（严格定义） |
| --- | --- | --- |
| `my_last_call` | `Call` | 我最后一个非 Pass 叫品（含 X/XX） |
| `my_suit` | `Suit \| 'none'` | 我最后一次花色叫品（忽略 X/XX/NT/Pass）；无则 `'none'` |
| `my_first_call` / `my_first_suit` | `Call` / `Suit\|'none'` | 我第一次非 Pass 叫品 / 对应花色 |
| `partner_first_call` / `partner_first_suit` | `Call` / `Suit\|'none'` | 同伴第一次非 Pass 叫品 / 对应花色 |
| `partner_opened` | `boolean` | 全场第一个非 Pass 叫品是同伴叫的 |
| `partner_opened_suit` | `Suit \| 'none'` | 同伴开叫（全场第一叫）的花色；开叫 1NT/2NT 时 `'none'` |
| `i_opened` | `boolean` | 全场第一个非 Pass 叫品是我叫的 |
| `opening_side` | `'ours' \| 'theirs' \| 'none'` | 首叫方（按座位阵营） |
| `opp_last_call` | `Call` | 对手最后一个非 Pass 叫品（含 X/XX） |
| `opp_suit` | `Suit \| 'none'` | 对手最后一次花色叫品 |
| `opp_first_suit` | `Suit \| 'none'` | 对手第一次花色叫品 |
| `opp_high_level` | `number` | 对手最高叫品阶数（0 表示对手未叫过） |
| `highest_bid` | `Call` | 当前最高叫品（最后一个真实叫品，不含 P/X/XX） |
| `highest_bid_level` / `highest_bid_suit` | `number` / `Suit\|'NT'\|'none'` | 最高叫品阶数 / 花色（无则 `'none'`） |
| `highest_bid_by` | `'ours' \| 'theirs' \| 'none'` | 最高叫品由哪方叫出 |
| `phase` | `'opening' \| 'response' \| 'rebid' \| 'later'` | 按**我方**（我+同伴）非 Pass 叫品次数：0 opening / 1 response / 2 rebid / ≥3 later |

说明：
- `partner_suit` **语义不变**（同伴最后一次花色叫品，旧规则依赖）；新规则用 `partner_first_suit` / `partner_opened_suit` / `partner_last_suit`（新增，等于 `partner_suit` 的显式别名，二者保持同值）。
- `evaluateWhen` 已支持 `convention_enabled/disabled` 与 `all/any/not`（`facts.ts` 已实现），但缺独立测试，TDD-4 补。

### 3.2 `SysState` 新增可选字段（`bridge-system`）

```ts
export interface SysState {
  id: string;
  pattern: string;
  when?: CallFacts;      // 状态守卫（facts v2）：不满足则跳过该状态
  priority?: number;     // 同 pattern 特异性时的状态优先级，默认 0，大者优先
  coverage?: 'exhaustive' | 'partial';
  description?: string;
  rules: SysRule[];
}
```

### 3.3 `SysRule` 上下文动作（`bridge-system`）

```ts
export type ActionTarget = 'partner_suit' | 'my_suit' | 'agreed_suit';
export type RuleAction =
  | { kind: 'raise'; target: ActionTarget; level?: number }       // 加叫目标花色；level 缺省=最便宜合法加叫
  | { kind: 'bid'; suit: Suit | ActionTarget | 'unbid' | 'cue'; level?: number }
  | { kind: 'cheapest'; strains?: Array<Suit | 'NT'>; minLevel?: number }
  | { kind: 'cue' };

export interface SysRule {
  id: string;
  priority?: number;
  when?: CallFacts;
  requires?: Constraint;
  call?: Call;           // 与 action 二选一，必须且只能有一个
  action?: RuleAction;
  shows?: Constraint;
  denies?: DenySpec[];
  alert?: AlertSpec;
  establishes?: EstablishSpec;
  convention?: string;
  explain?: string;      // 支持占位符 {call} {suit} {level}
  derivedDenies?: 'strong' | 'soft' | 'off';
  children?: ChildRef[]; // 仅静态 call 规则允许；action 规则禁止 children
}
```

**动作解析语义**（`resolveAction(action, { auction, legal, facts }) → { call } | { excluded: reason }`）：
- `raise(target)`：目标花色 = `agreed_suit`（若非 none）→ `partner_suit`（`target=partner_suit` 时优先）→ `my_suit`；无目标 → 排除「没有可加叫的花色」。`level` 给定 → 必须合法且高于当前叫品；未给定 → 该花色最便宜的合法叫品。
- `bid(suit)`：`suit` 字面量或 `partner_suit/my_suit/agreed_suit` → 该花色最便宜合法叫品；`unbid` → 在 `facts.unbid_suits` 中取 `bidRank` 最小的合法叫品；`cue` 等价于 `cue`。`level` 给定时取该阶（不合法则排除）。
- `cheapest`：在 `strains`（缺省四门花色，不含 NT；传了则按传入）中取 `≥ minLevel` 的最低合法叫品。
- `cue`：花色取 `facts.opp_suit`；`'none'` 则排除「对手没有可扣叫的花色」；取该花色最便宜合法叫品。
- 合法性一律用 `@hayato/bridge-core` 的 `legalCalls` / `bidRank`；**任何动作解析失败都是候选排除（stage: `'action'`），不是异常**。
- `explain` / `alert.text` 中的 `{call}`、`{suit}`、`{level}` 在解析后替换；`CandidateTrace.call` 记录解析后的真实叫品；`shows/denies/establishes` 与静态规则同义。
- **禁止 `children`**：后续状态由带守卫的后缀通用状态接住；校验报 `ACTION_CHILDREN_UNSUPPORTED`。
- `call` 与 `action` 同时存在/都不存在 → 校验报 `ACTION_INVALID`。

### 3.4 约定叫声明（`ConventionDef`）

```ts
export interface ConventionDef {
  name: string;
  description?: string;
  enabled: boolean;
  fallback?: 'rules' | 'none'; // 默认 'rules'：关闭后必须有自然替代规则；'none'：允许无替代
}
```

## 4. 状态寻址 v2 算法（`resolveContext`）

```
facts = computeCallFacts({auction, dealer, seat, system})
for state in loaded.states:
  spec = max(matchSpecificity(cp) for cp in state.compiled)   // 不变：anchored 1000 + literal*10 + tokens
  if spec == null: continue
  if state.when && !evaluateWhen(state.when, facts).ok: continue
  candidates.push({state, spec, priority: state.priority ?? 0})
if candidates.empty: return null
sort candidates by (spec desc, priority desc)
top = candidates[0]
if any other candidate with same (spec, priority): throw AmbiguousContextError(ids...)
return { state: top.state, alternatives: candidates.map(c=>c.state), stateKey: stateKeyOf(auction, dealer), facts,
         trace: { patternSpecificity: top.spec, statePriority: top.priority } }
```

- 精确状态（anchored）恒优先于后缀通用状态（`...` 开头）；`state.priority` 只在**同 pattern 特异性**之间决胜（同分后缀状态、或同 `?`/同通配结构）。
- 仍保留“并列即报错”：守卫不满足会被过滤；守卫都满足且优先级相同 = 体系配置错误，报错信息带状态 id、特异性、facts 快照与 auction。
- `ResolvedContext.alternatives` 从固定 `[state]` 改为“全部通过结构+守卫的候选（按排序）”；`stateKey` 算法不变。
- **静态校验**：对任意两状态，若各自存在一个 alt 取得相同的最高特异性且 `priority` 相同 → 报 `POTENTIAL_STATE_AMBIGUITY`（error，与运行时一致）。实现：对每个状态收集 `Set<spec>`，按 spec 分组，同组 >1 状态且 priority 相同 → 报错（不判断守卫能否同时满足，要求作者用守卫+优先级显式区分）。

## 5. 裁决分层 v2（`bridge-engine`）

`EngineConfig.fastPath` 增加 `degradeToSoft: boolean`（默认 `true`）。`chooseBid`（同步）新逻辑：

```
1) hard 命中：取最高 priority；同 priority 多叫品 → SystemConflictError（不变）
2) 无 hard：
   soft = evaluated 中 whenOk && !hard && softScore >= candidateFloor，按 (softScore desc, priority desc) 排序
   if soft.empty → fallback Pass（唯一允许 fallback 的情形）
   if soft[0].softScore >= fastThreshold → 选 soft[0]，mode 'soft'（不变）
   if arbitration.enabled && ports 可用 && window 合法 && margin < marginTrigger:
        result = arbitrate(窗口候选)  // 见下；失败/超时/无显著结果 → null
        if result → mode 'arbitrated'，记录 ArbitrationTrace
   if 未选出 && config.fastPath.degradeToSoft:
        选 soft[0]；mode 'soft'；modeDetail = { degraded: true, gap: 'runtime' }   // 不再 fallback
   else → fallback Pass（仅当 degradeToSoft=false 的显式配置）
```

- 新增 `chooseBidAsync(req, { solver?, sampler?, clock? })`：仅仲裁分支走异步；同步 `chooseBid` 永远走降级路径。现有调用方不改。
- 仲裁（接口定型，完整实现 M4）：候选窗口 top 2–4；`sampler.sampleDeals` 固定我的手牌与 known constraints（来自 knowledge 的 shows/denies）；每副用 `solver.ddTable` 算 4×5 表；对每个候选按 `auction + call` 推导定约并用复式计分与 IMP 对比（相对各候选均值或 par）；`meanGain >= minGainImps && meanGain > gainStderrMultiplier * stderr` 才换选；超时 `timeoutMs` 回退。种子 = `stateKey + configDigest`，保证可复现。
- `CandidateTrace.exclusion.stage` 增加 `'action'`；`modeDetail.degraded` 现在表示“软拟合降级选择”，测试需断言 `mode='soft'` + `degraded=true`。

## 6. 校验、自动黄金、门禁

### 6.1 `validateSystem` 新增检查

| code | 级别 | 检测 |
| --- | --- | --- |
| `ACTION_INVALID` | error | `call`/`action` 二选一缺失或同时存在；action kind 非法；level 越界；`bid.suit` 非法 |
| `ACTION_CHILDREN_UNSUPPORTED` | error | action 规则带 `children` |
| `CONVENTION_NO_ALTERNATIVE` | error | 规则带 convention c，`conventions[c].fallback !== 'none'`，但同状态无「非约定 call 相同（或同为等价 action）」或 `when.convention_disabled` 含 c 的规则 |
| `POTENTIAL_STATE_AMBIGUITY` | error | 同最高特异性 + 同 priority 的两个状态（不判断守卫可满足性） |
| `MISSING_COVERAGE` | warn | `state.coverage` 未声明 |
| `UNKNOWN_FACT_KEY` | error | `when`/`state.when` 出现 facts v2 与旧字段之外的键 |
| `RULE_CALL_ILLEGAL` | error | 精确分支内静态叫品 `bidRank(call) ≤ 分支前缀最高叫`（抓 6 条非法规则；见 11 §2 L0） |
| `BRANCH_GUARD_GAP` | warn | 状态 pattern 含多分支（如 `(2C|2H|2S)`）的同伴/对手叫牌，而规则未用 `when.partner_last_call` 等守卫限定分支（会与 L0 静态合法性联动报出非法/误用分支） |
| `SHADOWED_STATE` / `SHADOWED_RULE` | warn | 状态/规则在所有可达场景下被更具体状态或更高优先级规则覆盖（L1/L2 分析，见 11） |

### 6.4 形式化验证接入（`11-rule-forest-verification.md`）

- **Step 0/M1 必做**：L0 静态检查（含 `RULE_CALL_ILLEGAL`、约定矩阵、action 校验）；L1 规则级 Z3 的最小实现：`conflict`（同状态同优先级可同时满足 → 反例手牌）、`unsatRule`、`deadRule`、`gap`（exhaustive 状态的无规则手牌反例）——单座位一手牌 52 布尔，单查询 ms 级，**提前到 M1**（不等 M4 的完整 `bridge-analysis`）。
- **M1/M2**：L2 座位场景枚举（16 场景 facts 检查）与 pattern 自动机（状态歧义/可达/遮蔽）；L3 单元格穷举（每个状态按规则真假组合用 Z3 取代表手牌跑 `chooseBid` 断言）。
- **持续**：L4 运行时防线 + 属性 fuzz（300→1000 副）进 CI；L5 有界模型检查放 M4（仅关键不变量）。
- 维护流程：保存系统同步 L0 拦截；合并前 `validate-systems --formal` + `analyze:systems --smt` + `analyze:baseline` + `gap-gate`。

### 6.2 自动黄金（`bridge-bench`）

- `GoldenCase` 增加可选 `prefix?: Call[]`：runner 从 `prefix` 开始（校验 `isLegalAuction(prefix, dealer)`），再逐步断言 `expected`；未提供 `prefix` 行为不变。
- `bridge-bench autogolden --system <id> --out <file>`：
  1. 对每个 state 的每个 anchored alt：`tokens` 必须全是字面量 call（无 `*`/量词/非字面交替）；取第一个 alt 生成 `prefix`（`?` 前的叫品序列）。
  2. 当前座位 = `nextSeat(dealer='N', prefix.length)`；对 state 内每条带 `requires` 的规则：用 `dealConstrained({seats:{[seat]: rule.requires}, seed: 'auto-golden-'+rule.id, maxAttempts: 50000})` 找手牌。
  3. 从开头用引擎跑 `autoCall` 至目标步并记录实际 expected（含 `ruleId`、`call`、`alert`、`mode`）；要求目标步 `decision.ruleId === rule.id` 且 `mode === 'hard'`，否则该规则记为 skipped（原因：`prefix 不决定/requires 过宽/被更高优先级覆盖/不可满足`）。
  4. 输出 JSON 与统计：`generated / skipped / byReason / coveragePct`（分母=可反推前缀的规则数）。
- **负例（M2 后半）**：对同一规则用 `negate(requires)` 生成一个手牌，断言该规则未被选中（`ruleId !== rule.id`）；不可满足则跳过。负例用于防“规则条件写宽了”。

### 6.3 门禁

- `gap-gate.json`（仓库根目录，随 M1 落地）：
  ```json
  {
    "schemaVersion": 1,
    "min": { "bb.passRate": 75, "bb.allConventions.passRate": 78, "golden.passedPct": 100 },
    "max": { "bb.fallbackRate": 20, "bb.errors": 0, "selfPlay.fallbackRate": 10,
             "selfPlay.noStateShareOfFallback": 5, "selfPlay.errors": 0,
             "perf.chooseBidMs": 1.5, "perf.loadSystemMs": 25 }
  }
  ```
- CLI：`bridge-bench gate <snapshot.json> --gate gap-gate.json`：读快照指标 → 逐项判定 → 不达标退出码 1。开发中可用 `baseline-diff` 看趋势，最终验收跑 gate。
- 对拍语料：`node scripts/fetch-bb-corpus.mjs`（已有，落 `.cache/bb-corpus/`，不入库）→ `analyze:baseline` 自动读取。

## 7. 规则 v22 的生成策略（替换 `tmp/build-system*.py`）

- **生成器入库**：`packages/bridge-system/scripts/build-2-1gf.mts`（+ npm script `build:systems`），`two-over-one-gf.json` 仍作为生成物入库；幂等、可用测试比对脚本输出与文件一致。`tmp/build-system*.py` 删除/不再引用。
- **保留**：现有 173 个精确状态（主流程可读、golden 稳定）。
- **新增（通用后缀状态 + 守卫 + 动作）**，按 `analyze:gaps` 的 top 聚类分族：
  | 家族 | pattern 示例 | state.when | 动作规则示例 |
  | --- | --- | --- | --- |
  | 同伴加叫后续 | `... * - ?` | `last_call_by:'partner'`, `agreed_suit` 非 none | `raise(partner_suit, level:4)` / `Pass`（按 HCP） |
  | 我方开叫被放过后的平衡/续叫 | `... 1NT - P - P - ?` 等 | `highest_bid_by:'ours'` | `bid(unbid)` / `X` / `Pass` |
  | 竞争到三/四阶 | `... * - ?` | `my_role:'overcaller'/'advancer'`, `opp_high_level >= 2` | `raise(my_suit)` / `cheapest` / `Pass` |
  | 再叫第二套/示弱 | `... * - ?` | `phase:'rebid'`, `my_suit` 已知 | `bid(unbid, level:'cheapest')` / `cheapest` |
  | 应叫新花 | `... * - ?` | `my_role:'responder'`, `partner_opened` | `bid(suit:'unbid')` 等 |
  通用状态 `priority` 显式低于专门的精确状态（精确状态自动 1000+ 优先，通用之间靠 priority + when 区分）。
- **约定关闭替代**：每个约定规则在生成器里成对生成自然替代（`when: { convention_disabled: '<id>' }`），并在 `conventions[id]` 不写 fallback（默认 `'rules'`）→ 校验通过；确实无自然替代的（如 RKCB 4NT 无替代）标 `fallback:'none'`。
- **版本**：`version` 递增（v22），`ensureBuiltinSystems` 自动同步 DB 新版本；历史记录仍引用旧版本快照。
- **迭代纪律**：每次改规则生成器后固定跑 `analyze:gaps`（看 top 聚类，不按单例）→ 改家族模板 → `validate:systems` + `autogolden` → `analyze:baseline` 对照。

## 8. 测试先行清单（TDD，对应 `09-test-traceability.md` §5）

实现顺序 = 测试顺序；每项测试写好后先确认红，再实现：

1. `bridge-system/tests/facts-v2.test.ts` —— facts v2 全字段语义 + 边界（前导 Pass、争叫、NT 开叫、X/XX、partner_opened 等）。
2. `bridge-system/tests/state-v2.test.ts` —— 精确优先 / 守卫过滤 / priority 决胜 / 并列报错 / alternatives+trace。
3. `bridge-system/tests/action-rules.test.ts` —— 4 种 action 解析、非法→排除 stage='action'、占位符渲染、children 禁止、call/action 互斥。
4. `bridge-system/tests/validate-v2.test.ts` —— 5 个新 issue code 正反例；`when` 的 `convention_disabled`、`all/any/not` 求值。
5. `bridge-engine/tests/ladder.test.ts` —— 降级选 soft（非 fallback）、fastThreshold 保留、假 solver/sampler 触发 arbitrated、超时/无显著回退 soft、冲突仍报错。
6. `bridge-bench/tests/golden-prefix.test.ts` + `autogolden.test.ts` —— prefix 合法性校验与步进；正例生成命中 ruleId；不可反推/不可满足跳过并统计。
7. `bridge-bench/tests/gate.test.ts` —— 阈值解析、超限退出码、缺失指标处理。
8. `bridge-bench/tests/baseline.test.ts`（已有）—— 补充 `bb.degraded`/`modeCounts` 断言。
9. 属性测试（`bridge-deal` / `bridge-engine`）：同种子复现、约束必满足、叫品必合法、确定性；放在各自包 `tests/property.test.ts`（不引入重依赖，先写自生成随机用例）。
10. 规则生成器回归：`bridge-system/tests/generator.test.ts` —— 生成器幂等（两次输出一致）、生成结果通过 `validateSystem`、与入库 JSON 一致。

## 9. 一轮执行顺序（每一步有检查点）

| 步 | 内容 | 检查点（必须通过才进下一步） |
| --- | --- | --- |
| 0a | **Step 0 止血**（§0.1 六项，先写测试） | 新测试全绿；300 副 fuzz 非法 0 / 冲突 0；BB 不下降 |
| 0 | 建分支（如需）；确认基线快照与语料可复跑 | `npm run analyze:baseline` 输出与 `baseline-v21.json` 一致（除 generatedAt/性能抖动） |
| 1 | TDD-1 facts v2 | `workspace:test` 全绿；新测试全绿；BB 通过率不变（行为未变） |
| 2 | TDD-2 状态 v2（守卫/priority/alternatives） | 旧体系加载/校验全绿；`validate:systems` 6/6 |
| 3 | TDD-3/4 action DSL + 校验 v2 + L0 形式化静态（规则合法性/约定矩阵） | `validate:systems` 6/6（修完 6 条非法规则）；无新 error |
| 4 | TDD-6 golden prefix/autogolden + 对现有规则产出 auto golden | auto golden 生成：覆盖可反推规则 ≥ 80%；`validate:systems` 全过（含 auto） |
| 5 | TDD-5 ladder v2（同步降级） | BB fallback 明显下降；`soft` 模式出现；errors 0 |
| 6 | 约定替代 + 校验 `CONVENTION_NO_ALTERNATIVE` | 现有体系补齐 fallback 声明或替代规则后 0 error |
| 7 | 规则生成器迁入 + 规则 v22（通用状态/动作/家族）反复按 gap 聚类补；接入 L1 Z3（conflict/unsat/dead/gap）与 L2 场景/自动机 | 达到 §2 全部门槛；`analyze:baseline` + `gate` 通过；Z3 工作单归零或全部白名单 |
| 8 | 收尾：TDD-9/10、报告、traceability、F-017、版本/文档 | 所有命令通过；`04-testing-report.md` 贴 diff 表；未提交改动列清单 |

## 10. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 软拟合降级选错叫品，BB 通过率反而下降 | `degradeToSoft` 配置可关；用 baseline-diff 逐步看；软权重/阈值由 M4 tune-engine 调；测试钉住“fallback 只在无候选时出现” |
| 通用后缀状态与精确状态/彼此冲突（运行时 AmbiguousContextError） | 精确状态特异性天然优先；通用状态强制显式 `priority` + `when`；`POTENTIAL_STATE_AMBIGUITY` 静态报错；BB errors 必须为 0 |
| action 规则让解释/Alert/establishes 失真 | action 解析后走与静态 call 完全相同的 Alert/establishes/candidate 路径；explain 占位符单测；黄金断言 alert/ruleId |
| 规则数量暴涨导致加载/决策变慢 | 性能门槛（chooseBid ≤1ms、loadSystem ≤20ms）；loadSystem 缓存（P1-3）可在本轮顺手加 |
| 生成器与 JSON 不一致/手工改动丢失 | 生成器入库 + 幂等测试 + 文件头 `_generated` 注记（可选）；禁止直接手改生成物 |
| 自动黄金“自证正确”（expected 来自当前引擎） | 正例只用于**回归**；规则正确性靠需求反推的手写黄金 + BB 语料 + 人工审阅；负例用 negate(requires) 防条件写宽 |
| 一轮做不完 | 步骤 1–6 是 M1 可独立交付；步骤 7 达标失败时可延后但不回滚前面的机制；不支持半途改设计，问题写回本文决策记录 |

## 11. 本日已完成的准备（2027-01-01）

- 基线工具：`packages/bridge-bench/src/baseline.ts`、CLI `baseline` / `baseline-diff`、根脚本 `analyze:baseline` / `analyze:diff`；基线快照 `baselines/baseline-v21.json`（含 BB `modeCounts`/`degraded` 与自对弈模式分布）。
- 对拍语料可复现：`scripts/fetch-bb-corpus.mjs`（克隆到 `.cache/bb-corpus/`，不拷仓库文件；`.cache` 已 gitignore）；`gaps.ts` 默认读该缓存；新增按文件通过率、fallback/errors、无状态计数。
- 测试：`bridge-bench/tests/baseline.test.ts`（2 例）；`yaml` 声明为 devDependency。
- 需求↔测试映射与审计：`09-test-traceability.md`；`AGENTS.md` 与项目记忆加入 TDD + 需求对应硬约束。
- 未改任何引擎行为；本地服务继续在 `http://127.0.0.1:3100` 运行（生产构建，体系 v21）。


## 12. 执行结果（2027-01-01，M1 + M2 落地为 v23）

- **M1（全部完成并测试）**：facts v2（`facts-v2.test.ts` 4）；state v2（when/priority/alternatives/trace + 静态 `POTENTIAL_STATE_AMBIGUITY`，`state-v2.test.ts` 5）；action DSL（raise/bid/cheapest/cue + 排除 stage='action'，`action-rules.test.ts` 5）；校验 v2 五项（`validate-v2.test.ts` 6）；golden prefix/stopAfter（`golden-prefix.test.ts` 3）；autogolden 生成器 + CLI；`gate` + `gap-gate.json`；生成器入库 `scripts/build-2-1gf.ts`（幂等 `generator.test.ts` 3）；L1 最小 Z3 `bridge-bench/src/formal.ts`（`formal.test.ts` 5，含 13 张公理，eval/seat 保守跳过）。
- **M2（实现完成，阈值部分达成）**：软拟合降级默认开启（`degradeToSoft`），`mode=soft/degraded` 真实出现；`chooseBidAsync` 采样+DD+IMP 仲裁 + 超时回退（`ladder.test.ts` 6）；逼局中不再 Pass 出局（fallback 取最便宜合法叫品）；`sideStateOf` 让 forcing/gameForce/agreed_suit 事实可用；v23 规则重排与新增（195 主状态 + 6 共享 / 1038 规则，1038 规则 0 error）。
- **指标**：BB 默认 298→**375（67.1%）**、全约定 310→**383（68.6%）**、fallback 49.7%→**2.0%**、自对弈 fallback 51.1%→**2.6%**、无状态 350→**0**、黄金 6/6 且 fallback 步 20→1、errors 0、性能 loadSystem 14.7ms / chooseBid 0.37ms；门禁 8/10（未达 `bb.passRate ≥75` 与 `bb.allConventions.passRate ≥78`）。
- **未达标原因与接续**：见 `04-testing-report.md §13.4`（剩余 152 例为独特组合序列，需 M3 家族模板；autogolden 覆盖 55.1% 受 shadowed 231/prefix 140 限制；L1 全量求解待缓存/增量接入门禁）。
- **与设计偏差（已同步文档）**：① Z3 L1 临时落在 `bridge-bench/src/formal.ts`（依赖 `z3-solver@5.5.0`，高层 API `new Context('main')`），未单独建 `bridge-analysis` 包；② 用户实测 bug（1♥-2♣-2♥ 后 3♥ 无状态、GF 被 Pass）作为最高优先修复，新增 8 个 2/1 续叫状态并改逼局兜底；③ 13 项约定全部显式 `fallback:'none'`（当前无同叫品自然替代）。
