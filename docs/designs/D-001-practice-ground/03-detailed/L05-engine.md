---
id: PD-L05
title: 练习场详细设计 L05 — 叫牌引擎（@hayato/bridge-engine）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L05 叫牌引擎（`@hayato/bridge-engine`）

> 上位：`../02-architecture.md` §2.3（含 §2.3.1–2.3.5）、§4、§5，`../04-testing.md` §1。本文定义决策输入输出、匹配算法、约束上下文、派生 denies、三层裁决、模拟仲裁与 `AuctionSession`。

## 1. 职责与非职责

- 职责：根据「体系 + 叫牌历史 + 座位手牌」产出唯一叫品；给出候选与排除原因、命中规则、Alert、推理链；维护每个座位累积的 shows/denies 与 `establishes`；提供可撤回/可重放的会话状态；接受注入的 solver/sampler/clock 做模拟仲裁。
- 非职责：规则文件解析与校验（`bridge-system`）、发牌（`bridge-deal`）、约束求值语义（`@hayato/bridge-constraints`）、双明手求解（`bridge-solver`）、LLM 调用（`bridge-advice`）。

依赖：`@hayato/bridge-core, constraints, system`。`solver / sampler / clock` 由调用方注入（结构接口，无包依赖）。

## 2. 类型

### 2.1 输入与输出

```ts
export type CallMode = "hard" | "soft" | "arbitrated" | "fallback" | "undiscussed" | "user";
export type DecisionSource = "rule" | "user" | "fallback" | "llm";

export interface BidRequest {
  system: LoadedSystem;                 // 已加载/展开的体系
  config?: Partial<EngineConfig>;       // 本局/站点覆盖
  auction: readonly Call[];             // 已有叫牌
  dealer: Seat;
  vulnerability: Vulnerability;
  seat: Seat;                           // 本次叫牌座位
  hand: Hand;                           // 该座位真实手牌
  knowledge: ConstraintContext;         // 此前累积的推理状态（由 session 维护）
  mode: "normal" | "user-override";     // user-override: 用户手动叫了体系未定义/不推荐叫品
}

export interface CallDecision {
  seat: Seat;
  call: Call;
  mode: CallMode;
  ruleId: string | null;                // 命中规则（anyOf 合并时为首条，见 §4.3）
  ruleIds?: string[];
  explain: string;                      // 人类可读理由（= include 规则理由 + shows/denies 描述）
  alert: { required: boolean; text?: string } | null;
  establishes: EstablishState;
  candidates: CandidateTrace[];
  inference: InferenceDelta;
  arbitration?: ArbitrationTrace;
  modeDetail?: { degraded?: boolean; gap?: string; undiscussed?: true };
  config?: EngineConfig;                // 本步生效配置快照（用于回放）
  source: DecisionSource;
}

export interface CandidateTrace {
  call: Call;
  ruleId: string | null;
  ruleIds?: string[];
  origin: "rule" | "fallback";
  priority: number;                       // 规则优先级（大者优先）；fallback 为 -1
  status: "selected" | "excluded" | "near-miss" | "losing-arbitration";
  hardMatch: boolean;
  softScore?: number;                     // 0..1
  exclusion?: {
    stage: "when" | "requires" | "priority" | "arbitration" | "undiscussed";
    reason: string;
    violations?: Violation[];
  };
  isFallback?: boolean;
}
```

### 2.2 约束上下文与推理增量

```ts
export interface ConstraintEntry {
  constraint: Constraint;
  source: "rule" | "derived" | "natural";  // 派生 = 被跳过的高优先级规则；natural = 对手叫品的自然读法
  ruleId?: string;
  callIndex: number;
  strength?: "strong" | "soft";            // 派生 deny 的权重
}

export interface SeatKnowledge {
  seat: Seat;
  shows: ConstraintEntry[];
  denies: ConstraintEntry[];
  establishes: EstablishState;
}

export interface ConstraintContext {
  bySeat: Record<Seat, SeatKnowledge>;
  // 某座位已显示的约束（用于引擎代叫/采样时把它当已知手牌条件）
  constraintsFor(seat: Seat): Constraint[];
}

export interface InferenceDelta {
  added: ConstraintEntry[];                // 本步新增（shows + denies + derived）
  derivedDenies: Array<{ fromRule: string; showRule: string; constraint: Constraint; strength: "strong" | "soft" }>;
  seatSummary: ReadonlyArray<{ seat: Seat; shows: number; denies: number }>;
}

export interface EstablishState {
  forcing: "none" | "one_round" | "game";
  gameForce: boolean;
  agreedSuit?: Suit;
  asking?: { convention: string; by: Seat; startCallIndex: number } | null;
}
```

### 2.3 端口（注入）

```ts
export interface SolverPort {               // 与 @hayato/bridge-solver 的 DdsSolver 结构兼容
  ddTable(deal: Deal, dealer: Seat, vulnerability: Vulnerability): Promise<DdTable>;
}
export interface SamplerPort {              // 由 bridge-deal 适配：按约束发牌（含固定已知手牌）
  sampleDeals(input: {
    fixedSeat: Seat; fixedHand: Hand;
    seatConstraints: Partial<Record<Seat, Constraint>>;
    count: number; seed: string | number;
  }): Deal[];
}
export interface Clock { now(): number }
```

不传 `solver`/`sampler` 时仲裁层自动跳过并在 `modeDetail.degraded = true` 记录（不阻塞硬/软匹配）。

### 2.4 配置

`EngineConfig`（zod schema，字段与默认值见 `../02-architecture.md` §2.3.5）：`softWeights`、`fastPath { fullMatch, fastThreshold, candidateFloor }`、`arbitration { enabled, marginTrigger, minCandidates, maxCandidates, samplesPerCandidate, gainStderrMultiplier, minGainImps, timeoutMs }`。合并优先级：调用方 `config` > （站点配置由调用方合并进来）> `DEFAULT_ENGINE_CONFIG`。`CallDecision.config` 记录生效值，回放用快照。

## 3. 主流程 `chooseBid`

```
chooseBid(req):
  1. 校验：req.seat 是下一个应叫者（legalCalls 非空）、hand 合法、system.loaded
  2. node = resolveContext(system, auction, dealer, seat)   // 规范化 stateKey + 最具体情境（L04）
  3. 若无可用 node：
       - mode='normal' → 走 fallback 层（§5）
       - mode='user-override' → 标 undiscussed（§6）
  4. 候选生成（§4）：
       rules = node.rules 中 seat 视角可用、约定叫已启用的规则（按 priority 降序）
       对每条规则：
         a. when 求值（叫牌事实）→ 不成立：candidate(excluded, stage='when')
         b. requires 硬求值 → 失败：记录 violations，进 soft 计算
         c. 通过：hard 命中
  5. 裁决（§4.2–4.4）：
       - 唯一 hard 命中 → 选中（mode='hard'）
       - 多条 hard 命中：若叫品相同 → 合并 anyOf；若叫品不同且同优先级 → 抛 SystemConflictError；
         不同优先级取最高，其余记 excluded(priority)
       - 无 hard 命中：
           soft 分数 = scoreSoft(requires) for 每条 when 成立的规则
           取最高分规则；若 >= fastThreshold → 选中（mode='soft'）
           若落入仲裁窗口且仲裁可用 → 仲裁（§7）
           否则 → fallback（若启用）或 NoMatch（§6）
  6. 更新推理：selected 规则的 shows/denies 入上下文；计算并追加派生 denies（§4.5）；
     更新 establishes（§4.6）；若选中规则标 alert → alert
  7. 组装 CallDecision：explain / candidates / inference / arbitration / config / source='rule'
```

**explain 与 choose 同源**：`explain` 只由本流程已算出的 `ruleId`、规则 `explain` 模板、shows/denies 的 `describe()` 拼出，**不存在独立的解释计算路径**；`explainBid(req)` 直接调用 `chooseBid(req).explain`。

## 4. 规则匹配细节

### 4.1 `when`（叫牌事实）与 `requires`（手牌约束）

- `when` 由 `bridge-system` 求值（输入 `CallFacts`），**不参与软分**；不成立即整条规则排除，并在 `CandidateTrace.exclusion` 记录 `stage='when'` 与原因（如 `约定叫未启用`、`非争叫位置`）。
- `requires` 由 `bridge-constraints` 求值；硬失败时记录 `violations`（用于展示与软分）。
- **同叫品多规则**（anyOf）：在选中之后合并其 `shows` 与 `alert`、`explain`；任一规则标 alert 则该叫品需 alert（提示文案取首条）。

优先级约定：`priority` 越大越优先；同一节点内允许并列，但并列且硬命中不同叫品 → `SystemConflictError { nodeKey, ruleIds }`（不静默取第一条）。`bridge-system` 的静态校验应在加载期发现同一类冲突，运行期报错是兜底。

### 4.2 硬匹配与软拟合的分界

- `hard` = 存在硬命中的规则（`requires` 全满足，或规则无 `requires`）。
- `soft`：仅当**没有任何 hard 命中**时启用；对所有 `when` 成立的规则算 `scoreSoft(requires)`。
- 阈值：`softScore >= fastThreshold (0.9)` → 直接选中并停止（快速路径）；`< candidateFloor (0.25)` → 排除；介于两者 → 进仲裁候选池。
- 平局（同分）：按 `priority` 高者 → 描述符更紧（shows 约束数量/严格度，由引擎调 compareDescriptor Tightness）→ 规则定义顺序（稳定）。

### 4.3 候选与排除原因

每条进入考虑的规则/fallback 都有一条 `CandidateTrace`，至少含 `status` 和 `exclusion`（如 `requires 不满足：hcp 18 不在 [15,17]（差 1 点）`）。候选按（hard、priority、softScore）排序输出，UI 可直接渲染「为什么不是 XX」。

### 4.4 派生 denies（derived denies）

**触发**：本步选中规则 `R`（叫品 `c`）之后，对同一节点、同一解释上下文（同一 `stateKey` 匹配到的同一 node）中：

1. 取所有 `priority > R.priority` 且 `when` 成立（即本来在同情境下优先于 R、只是 `requires` 没满足）的规则 `X`；
2. `X` 的 `shows`（若为空则跳过）；
3. 为当前座位追加 `not(X.shows)`，`source='derived'`，`strength` 取 `X.derivedDenies ?? 'strong'`（`'off'` 时跳过）；
4. 上限 `MAX_DERIVED = 8` 条（按 `priority` 从高到低取），避免一次叫牌堆出指数级约束；
5. 若 `X` 的 `when` 依赖的配置/约定叫未启用，不派生。

**边界（必须遵守，测试锁定）**：

- 只在**同一解释上下文**内派生，不跨情境；
- 只对**本方体系座位**派生（搭档与用户同侧）；对手叫品只给 `source='natural'` 的粗粒度自然读法，绝不按我方体系派生 denies；
- 只有 `when` 成立的规则才能被“取反”——规则本身条件不成立时，它没被选中不代表被否认；
- 派生条目在 UI 推断面板标注「派生」及来源规则，可被体系作者导出为显式 `denies`（阶段 3 编辑器）。
- 任何派生出现**自相矛盾**（与已有 shows/denies 的合取不可满足）→ 记 `knowledgeConflict` 警告（不阻断叫牌；测试断言正常体系为 0）。

### 4.5 `establishes` 更新

`prev = knowledge.bySeat[seat].establishes` 与新规则 `establishes` 合并：

| 字段 | 规则 |
| --- | --- |
| `forcing` | 新值覆盖旧值；同一叫品同时给 `game` 与 `one_round` 取更强（`game`） |
| `gameForce` | 一旦 `true`，直到该方叫到成局或叫停（pass out）才清；被对手加倍不自动清 |
| `agreedSuit` | 新值覆盖；`asking` 存在且有约定将牌时不覆盖 |
| `asking` | 规则声明「发起问叫」→ 设置为 `{convention, by: seat, startCallIndex}`；搭档答叫（规则标 `answers`）或叫牌结束/撤回 → 清除；对手插叫不消除（待用户规则显式处理） |

「逼叫纪律」校验（测试与门禁用，运行时仅警告）：`gameForce` 进行中不得 pass 结束；`forcing=one_round` 的下一叫（若搭档未叫到）不得 pass。

## 5. fallback 层（代码层，不进 YAML）

当无 hard 命中、软分也未达阈值（或仲裁未启用/无候选）时，使用**通用自然读法**（`origin='fallback'`、`isFallback=true`、`mode='fallback'`、`priority=-1`）：

| 场景 | fallback 叫品 |
| --- | --- |
| 无更好选择 | Pass |
| 同伴叫过花色且我方有配合 | 最便宜加叫（不超过成局） |
| 开叫后无争叫/无更好选择 | 3 阶以下最便宜新花（一轮逼叫） |
| 有挡张且无更好选择 | 最便宜 NT（不超过 3NT） |
| 对手叫牌后 | 技术性加倍 / 惩罚性加倍（按点数+配合简单判定） |
| 被迫接力 | 最便宜合法叫品 |

fallback **不生成约定叫**（无扣叫/无转移）。返回值带 `isFallback` 和自然读法 `explain`，**不写 shows/denies 进 `ConstraintContext`**（只有自然读法展示）。完整体系的黄金集与语料门禁要求 `mode in ('fallback','undiscussed')` 计数为 0（D35）。

## 6. no-match 与 undiscussed

- **引擎代叫且无规则/无 fallback**：抛 `NoMatchError { nodeKey, seat, auction }`，会话进入 `engine-gap` 状态：界面提示「引擎无匹配规则（体系缺陷）」，允许用户手动代叫或跳过该牌；记录到 `practice_sessions.decisions_json`（该步 `modeDetail.gap`）与门禁报告。**绝不静默 Pass**。
- **用户手动叫了体系未定义的叫品**（`mode='user-override'`）：
  - 记录 `decision { call, mode: 'undiscussed', source: 'user', alert: null }`；
  - 推理增量只给 `source='natural'` 的示意读法（如「自然叫：该花色 5 张以上，逼叫不明」），**不写入约束上下文**（避免污染后续引擎/推断面板）；
  - UI 在叫品上标记 `未讨论`（虚线边框/小标）。

## 7. 模拟仲裁（`arbitrate`）

仅在 `arbitration.enabled === true` 且**非用户座位**（自动代叫的搭档/对手；用户座位只在可选建议里展示，不自动选）时触发。

**触发条件**：快速路径未定（无 hard 命中且最高 soft < 0.9）且候选数在 `[minCandidates, maxCandidates]`、前二候选分差 < `marginTrigger`，或硬/软层并列按平局规则悬而未决（可选）。候选 = `when` 成立且 `softScore >= candidateFloor` 的规则，按 soft 分数降序取前 `maxCandidates`。

**算法**：

```
arbitrate(candidates, request, sampler, solver, cfg, rng, clock):
  t0 = clock.now()
  n = cfg.samplesPerCandidate
  deals = sampler.sampleDeals({ fixedSeat: seat, fixedHand: hand,
            seatConstraints: constraintsOfOthers(knowledge),
            count: n, seed: derive(rng.seed, step) })
  若 deals.length < n/2 → degraded = true, return fastPathResult

  for d in deals:
    for cand in candidates:
      auction2 = auction + [cand.call]
      rollout = deterministicFastRollout(systemOfBothSides, auction2, d, config)  // 仅硬/软快路径，不再仲裁
      contract = deriveContract(rollout); if none → 本牌该候选无结果
      tricks = solver.ddTable(d, dealer, vulnerability) 作用到 contract
      imp = scoring + impsForDiff 得到该候选相对基准的得分
    每张牌记录各候选 imp（配对）
  每候选 mean, stderr（配对差值）
  best = argmax mean
  gain = mean(best) - mean(fastPathWinner)
  if gain > cfg.gainStderrMultiplier * stderr(best - fastPathWinner) && gain >= cfg.minGainImps
     → call = best, mode='arbitrated'
  else → keep fastPathWinner
  if clock.now() - t0 > cfg.timeoutMs → degraded = true（回退到快速路径结果）
  返回 { chosenCall, candidates 均值/标准误, samples, seed, degraded, overturned }
```

- **一致性采样**：传给 `sampler` 的 `seatConstraints` 来自当前 `ConstraintContext`（搭档按我方体系 shows/denies；对手若有约束则按其体系/自然读法），已知手牌固定；`seed` 由 `(sessionSeed, callIndex)` 派生，保证可复现。
- **rollout**：对每个采样牌从候选叫品后继续以**确定性快速路径**（禁仲裁）叫到结束；搭档按我方体系、对手按其体系；用户座位视为按体系走（练习场景）。
- **判据常量**：`gainStderrMultiplier=1.5`、`minGainImps=0.4`、`timeoutMs=1500`（都在 `EngineConfig.arbitration`，可配、可调参）。
- **输出** `ArbitrationTrace`：`{ trigger, candidates: [{call, meanImp, stderr}], fastPathWinner, chosen, samples, seed, degraded, elapsedMs }`，进 `CallDecision.arbitration` 与记录（可回放）。
- **平局**：`gain` 不满足门槛时保留快速路径赢家；若快速路径赢家不唯一 → 按 §4.2 平局规则。

## 8. 会话状态机 `AuctionSession`

```ts
export interface SessionInput {
  system: LoadedSystem;
  oppSystem?: LoadedSystem;           // 无对手模式为 undefined 或同体系
  deal: Deal; dealer: Seat; vulnerability: Vulnerability;
  userSeat: Seat | null;              // null = 全引擎（语料/自对弈）
  mode: "no-opponent" | "with-opponent" | "selfplay";
  engineConfig?: Partial<EngineConfig>;
  seed: string | number;
  solver?: SolverPort; sampler?: SamplerPort; clock?: Clock;
}
export interface SessionState {
  calls: readonly Call[];
  decisions: readonly CallDecision[]; // 与 calls 一一对应
  knowledge: ConstraintContext;
  ended: boolean;
  gap?: { callIndex: number; seat: Seat; message: string } | null;
  contract?: Contract | null;
}
export interface AuctionSession {
  readonly state: SessionState;
  apply(call: Call): AuctionSession;            // 不可变：返回新 session
  autoCall(): AuctionSession;                   // 引擎代叫下一步
  undoTo(callIndex: number): AuctionSession;    // 截断到第 callIndex 次叫牌之后（0 = 清空）
  suggested(): CallDecision | null;             // 用户座位：当前推荐决策（不落状态）
}
export function createSession(input: SessionInput): AuctionSession;
export function replaySession(input: SessionInput, calls: readonly Call[]): AuctionSession;
```

规则：
- `apply` 校验合法性（`legalCalls`）与是否轮到该座位；用户座位（`normal`）允许任意合法叫品（含 `undiscussed`）；引擎座位调用 `chooseBid`。
- **撤销**：`undoTo(i)` 直接截断 calls/decisions 并**从头重放**恢复 `knowledge/establishes`（确定性保证与直接到达一致）；后续 `undo` 范围不含未定义状态。重放不可变，原 session 不被修改。
- 结束条件：三 Pass 或叫后三 Pass（复用 `@hayato/bridge-core` 的叫牌合法性）；结束后 `contract = deriveContract(calls, dealer)`。
- 引擎 gap 时 `state.gap` 置位，`autoCall` 抛 `NoMatchError`；UI 提供手动代叫入口（该叫记为 `source='user'`，不写入推理）。
- 叫牌进程条点击历史 → 读 `decisions[i]`（已含快照），无需重算。

## 9. 可解释性与快照

- `CallDecision` 完整可序列化（JSON），无函数/循环引用；与 `sb` 快照测试逐字段比对（`../04-testing.md` §1 E）。
- 所有时间/随机性都从 `clock`/`rng` 来；`decisions[i].config` 记录当时 `EngineConfig`，`callIndex`/`seed` 记录派生种子。
- `explain` 模板来自规则；引擎只负责把 `rule.explain` + `shows/denies` 的 `describe()` 组合；**任何不改决策流程的措辞变化必须过 review**（快照 diff）。

## 10. 性能预算

| 操作 | 目标 |
| --- | --- |
| `chooseBid` 无仲裁（阶段 1） | p95 < 20ms（Node，单核，2/1GF，≤40 条规则/节点） |
| `scoreSoft` 全规则 | 单步合计 < 5ms |
| 仲裁 | 受 `timeoutMs` 约束；超时返回 `degraded` 不阻塞 UI（浏览器在 Worker 中执行） |
| `undoTo` 重放 | 单步 < 5ms；整段重放 < 50ms |

## 11. 测试清单（与 `../04-testing.md` §1 B/E/I 对应）

1. **规则级**：每条规则正例 + 反例断言 `call / ruleId / alert / shows / denies / establishes / explain`；硬失败时 `exclusion.stage='requires'` 且 violations 正确。
2. **when vs requires**：`when` 不成立 → 绝不进入 soft 候选。
3. **派生 denies**：同情境被跳过的高优先级规则产生 `not(shows)`；跨情境不产生；对手座位不产生；`when` 不成立不产生；上限 8 条；与显式 denies 合并去重。
4. **优先级与冲突**：同优先级不同叫品抛 `SystemConflictError`；同叫品 anyOf 合并 shows/alert。
5. **fallback**：各类 fallback 场景；不产生约定叫；不写约束上下文。
6. **no-match / undiscussed**：引擎代叫 no-match 不返回 Pass；用户 undiscussed 只记 natural、不写入上下文。
7. **仲裁**：门槛/超时/降级；`solver`/`sampler` 缺失时不崩；同 seed 可复现；用户座位不仲裁。
8. **会话**：`undoTo` 后重放与直接到达逐字段一致；结束条件；`gap` 状态；不可变（原对象不变）。
9. **不变量**：自对弈 500 副全部合法终止；gameForce 中不 pass 结束；合法叫品。
10. **性能**：`chooseBid` p95、`undoTo` 预算基准。
11. **属性/模糊**：随机合法体系/序列不崩溃；随机约束组合下 `scoreSoft ∈ [0,1]`。

## 12. 与记录的衔接

`practice_sessions` 存 `calls_json`、`decisions_json`（`CallDecision[]`，含 candidates/inference/arbitration/config/explain/alert）、体系引用 `(ns_system_id, ns_system_version)` + `ns_overrides_json`、`(ew_system_id, ew_system_version)` + `ew_overrides_json`、`seed`、`engine_config_json`（列定义见 `P01-data-model.md`）。回放用 `replaySession` + `bidding_system_versions` 中的体系文档 + overrides，断言重放结果与记录逐字段一致（存储层与引擎的一致性测试）。
