---
id: PD-L03
title: 练习场详细设计 L03 — 约束发牌（@hayato/bridge-deal）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L03 约束发牌（`@hayato/bridge-deal`）

> 上位：`../02-architecture.md` §2.1（含 §2.1.1 与 redeal 对照）、`../04-testing.md` §1。本包是**练习场的牌源**：按结构化条件发牌、seed 可复现、失败可诊断。能力目标 ≥ redeal（见 §10 对照）。

## 1. 职责与非职责

- 职责：`DealSpec` 校验；`predeal`/`fixedCards`；拒绝采样发牌；seed 可复现；尝试上限与 `DealUnsatisfiableError`；不可满足诊断 `explainDealFailure`；向引擎提供 `SamplerPort` 适配（仲裁采样）；阶段 2 的 `SmartStack` 与脚本钩子接口。
- 非职责：约束语义（`bridge-constraints`，本包**不解释**约束字段，只调 `evaluate/matches`）；体系与规则（`bridge-system`/`bridge-engine`）；DDS 后置过滤（由调用方传 `accept` 谓词，或上层在候选外循环）。

依赖：`@hayato/bridge-core`、`@hayato/bridge-constraints`。

## 2. 类型

```ts
export interface DealSpec {
  dealer: Seat;
  vulnerability: Vulnerability;
  /** 各座位手牌约束（self 作用域），缺省 = 无约束 */
  seats?: Partial<Record<Seat, Constraint>>;
  /** 预置牌：字符串数组，语法见 §3.2 */
  predeal?: string[];
  /** 指定牌归属（与 predeal 可混用） */
  fixedCards?: Partial<Record<Card, Seat>>;
  /** 可复现种子；缺省由调用方生成（服务端/页面生成字符串），包内不调用 Math.random */
  seed: number | string;
  /** 尝试上限，默认 200_000 */
  maxAttempts?: number;
  /** 阶段 2：倾向于均型（SmartStack），阶段 1 校验字段但忽略 */
  preferBalanced?: boolean;
  /** 可选后置谓词（如 DDS 过滤：“只发 4S 成局的牌”）；在约束通过后再判 */
  accept?: (deal: Deal) => boolean;
}

export interface DealResult {
  deal: Deal;
  seed: string;       // 规范化后的种子字符串（记录/回放用）
  attempts: number;   // 实际尝试次数（1 起）
}

export class DealSpecError extends Error { code: string; path: string; detail?: string }
export class DealUnsatisfiableError extends Error {
  code: "DEAL_UNSATISFIABLE";
  seed: string;
  attempts: number;
  hint: string[];     // 人类可读诊断（见 §6）
}

export function validateDealSpec(input: unknown): DealSpec;   // zod + 语义校验，失败抛 DealSpecError
export function dealConstrained(spec: DealSpec, opts?: { rng?: Rng; onAttempt?: (n: number) => void }): DealResult;
export function generateDeals(spec: DealSpec, count: number, opts?: { startSeed?: string | number; onAttempt?: (n: number) => void }): DealResult[];
export function explainDealFailure(spec: DealSpec, attemptLimit?: number): string[];
```

**`SamplerPort` 适配**（给 `bridge-engine` 仲裁用，L05 §2.3）：

```ts
export function createSampler(defaultSeed?: string): SamplerPort;
// sampleDeals({ fixedSeat, fixedHand, seatConstraints, count, seed }):
//   把 fixedHand 转为该座位的 holds 约束，并按 seed 派生 count 个子种子，
//   逐个 dealConstrained；单个子种子失败跳过（不抛），返回成功数组。
```

## 3. spec 语义

### 3.1 约束合并

一个座位的实际约束 = `seats[seat]`（若有）∧ 该座位所有固定牌（`predeal` 解析结果 + `fixedCards`）的 `holds { all: true }`。**固定牌与座位约束冲突时不在校验期判死**（约束语言可能无法静态判定），交给采样失败与诊断；但以下静态矛盾直接 `DealSpecError`：

| 情况 | 错误码 |
| --- | --- |
| 同一张牌被固定给两个座位（predeal 与 fixedCards 合并后） | `FIXED_CARD_CONFLICT` |
| 同一座位固定牌 > 13 张 | `TOO_MANY_FIXED_CARDS` |
| predeal 条目语法非法 / 出现重复牌（同座位重复写同一张） | `BAD_PREDEAL` |
| `maxAttempts` 非正整数 | `INVALID_MAX_ATTEMPTS` |
| 座位数/约束结构非法（zod） | `INVALID_SPEC` |

### 3.2 `predeal` 语法

每条字符串：`<Seat>:<card> <card> ...`，如 `"N:SA SK SQ H7"`、`"E:DA DK"`。

- `Seat` ∈ `N|E|S|W`；冒号后是空白分隔的牌张 token，逐个经 `parseCard` 解析（接受 `SA`/`S10`/`ST`/`♠A`）。
- 同一座位可写多条，合并；同一张牌重复出现（跨条或座内）→ `BAD_PREDEAL`。
- 与 `fixedCards` 等价的语义（固定牌归属）；`fixedCards` 用 `"SA": "N"` 形式表达同一件事，二者混用合并去重。
- 不提供“整手 PBN 字符串”语法（避免与“部分固定牌”的语义混淆）；固定整手用多条或 `fixedCards`。

### 3.3 种子

- `seed` 数字 → `String(seed)`；字符串原样（长度上限 128，超限 `INVALID_SEED`）。
- 同 `spec`（含约束、predeal、fixedCards、accept）+ 同 `seed` → 同一副牌、同一 `attempts`（在相同代码版本下）。
- `generateDeals(spec, count)`：第 i 副种子 = `seed#i`（`0..count-1`），并写入每个 `DealResult.seed`。

## 4. 采样算法（拒绝采样）

```
dealConstrained(spec, opts):
  s = validateDealSpec(spec)                       // 含 predeal/fixedCards 归一化
  fixed = mergeFixedCards(s)                       // Record<Card, Seat>
  rest = fullDeck() - fixed                        // 剩余牌池
  seats = 补齐座位约束（含固定牌 holds）
  rootRng = opts?.rng ?? createRng(s.seed)
  dealRng = rootRng.fork("deal")
  for attempt in 1..maxAttempts:
    rng = dealRng.fork(String(attempt - 1))        // 与 attempt 绑定：失败重试可复现、可并行拆批
    deal = shuffleInto(rest, fixed, rng)           // 见下
    if quickReject(deal, seats) continue           // 逐座位短路判约束，不通过立刻下一次
    if s.accept && !s.accept(deal) continue
    return { deal, seed: String(s.seed), attempts: attempt }
  throw new DealUnsatisfiableError(...)            // hint = explainDealFailure(s, maxAttempts)
```

**`shuffleInto(rest, fixed, rng)`**
1. 对 `rest` 做 Fisher–Yates（`shuffle(rng)`）。
2. 按座位 `N,E,S,W` 顺序，把洗好的牌依次填入各座位，直到每座 13 张（已固定牌计入 13 张）。
3. 每座填满后 `normalizeHand`（降序）。

> 说明：这不是“随机洗牌后整手筛”，而是**固定牌先占位、剩余牌随机分配**（语义上等价于在满足固定牌的均匀分布上采样；redeal/Dealer 的 predeal 行为一致）。若固定牌为空，等价于均匀随机发牌。

**`quickReject`**
- 每座位构造 `HandView`（复用或等价计算 `hcp/lengths/has/shape`），按 `evaluate(seats[seat], view)` 短路；第一个失败的座位立即返回。
- 固定牌的 `holds` 保证必过，不重复判（合并时把固定牌从约束检查排除，只在构造约束时保留给诊断展示）。
- 热路径使用 `matches`（短路且不收集 `violations`）；**不分配**每手临时大对象（复用 `HandView` 构造器小对象即可）。

**性能预期**：典型约束（单座位 HCP 区间 + 牌型 / 双座位高花长度）≥ 1000 副/秒（Node，M 系列）；`onAttempt` 每 256 次回调一次（避免 UI 卡顿，由调用方节流也可）。

**为什么不用按约束直接构造/权重分配**：通用约束（任意逻辑组合、跨座位）下直接构造复杂度不可控；拒绝采样实现小、正确性可证（返回的牌必然满足约束）。约束过紧时由上限 + 诊断兜底；`predeal`/`fixedCards` 已把“先验强的条件”从随机搜索里移出。

## 5. 可复现与并发

- **尝试间独立性**：第 `i` 次尝试使用 `dealRng.fork(String(i))`，因此“中途取消/分批跑”与“一次跑完”在同一 attempt 序列上结果一致；`generateDeals` 按 `seed#i` 独立，可并行（Worker/多进程）且顺序无关。
- **与仲裁采样一致**：`createSampler` 用 `createRng(seed).fork("sample:"+i)`，不共享全局状态。
- 不使用任何全局随机源；`opts.onAttempt` 仅回调计数，不参与抽样。

## 6. 不可满足诊断 `explainDealFailure`

分**静态**与**统计**两层，返回 `hint: string[]`（按可能性排序，最多 5 条）：

| 层 | 检查 | 输出示例 |
| --- | --- | --- |
| 静态 | 固定牌冲突、固定牌超 13、`dealer/vul` 合法、座位约束的 `validateConstraint` 必过 | `座位 E 固定了 14 张牌` |
| 静态 | 未固定牌数 < 未固定座位需求（`52 - fixedCount != Σ(13 - fixedOf(seat))` 不可能，但固定牌冲突已覆盖；仅校验总量） | — |
| 静态 | 约束字段级不可能：如 `hcp.min > 37`、`shape` 与 `suitLengths` 明显冲突（`min` 之和 > 13 或 `max` 之和 < 13，按座位内 `and` 顶层分析） | `座位 S 的「黑桃 ≥ 6」与「黑桃 ≤ 4」同属一个 and 且不可同时满足` |
| 统计 | 重跑一段尝试（复用 `maxAttempts` 上限的前 N 次，或单独采样样本 `min(maxAttempts, 5000)` 次），按**座位**与**约束节点**统计失败率；取失败率最高的前几条 | `最常不满足：座位 S「15-17 点」（99.7% 尝试失败）；其次：座位 N「黑桃 5 张以上」（88.1%）` |
| 提示 | 约束过紧（总通过率为 0 或极低）时给出放宽建议：`可放宽 HCP 区间宽度 / 减少多座位同时约束 / 检查牌型与长度是否冲突` | |

- 诊断本身**不做二次搜索，不静默放宽**；`dealConstrained` 失败时不能返回“最接近”的牌（除调用方显式调 `findNearest`，阶段 2 可做，不在阶段 1）。
- 诊断只读 spec，可独立调用（编辑器/发牌面板显示“为什么发不出来”）。

## 7. 延伸能力（按 `../02-architecture.md` §2.1.1 对照 redeal）

| redeal 能力 | 本包落点 | 阶段 |
| --- | --- | --- |
| 结构化条件（hcp/shape/suit length/指定牌/逻辑） | `seats[seat]: Constraint`（L02 全套） | 1 |
| predeal | `predeal` / `fixedCards`（§3.2） | 1 |
| 自定义 evaluator | 通过 L02 `EvaluatorRegistry` 传入 `EvalContext`（`DealSpec.evaluators?` 见下） | 1 |
| 输出统计（average/frequency） | `bench`/上层聚合；`generateDeals` 提供批量结果 | 1 |
| DD 后置过滤 | `accept` 谓词 + 上层构造（注入 solver） | 1（接口）/ 2（面板） |
| 脚本钩子 `accept/initial/do/final` | `DealHooks` 接口 + 沙箱执行在 hayato/bench 侧（阶段 2） | 2 |
| SmartStack / swapping | `preferBalanced` 为入口（阶段 2，算法见下） | 2 |
| 显式 seed | `seed` 全程显式、可回放（redeal 未暴露显式 seed 接口，这是我们的**超越项**） | 1 |
| 不可满足诊断 | `explainDealFailure`（redeal 只报 `DealError`） | 1 |
| 与引擎同语义约束 | 发牌/推理/校验同一套 `Constraint` 求值器（L02 §9） | 1 |

**自定义 evaluator**：`DealSpec` 扩展字段 `allowedEvaluators?: string[]`? 实际做法：调用方把 `EvalContext { registry }` 通过 `opts.ctx` 传入 `dealConstrained`（`DealSpec` 本身保持纯 JSON 可序列化，记录与回放不受影响）；引擎内部始终传入注册表合并后的默认集合。

**阶段 2 的 SmartStack（`preferBalanced`）**：在拒绝采样通过后再叠一层“偏向均型/常见牌型”的加权策略——按目标牌型分布（如 `balancedWeight: 0.6`）用轮盘决定每座目标形状，再优先从满足形状的牌池抽样；**保证分布权重可配置且回放一致**；阶段 1 只校验字段并忽略（避免未定参数影响黄金集）。

**阶段 2 的脚本钩子**（接口先定，实现后置）：

```ts
export interface DealHooks {
  initial?(spec: DealSpec): void | Record<string, unknown>;   // 预处理/计算状态
  accept?(deal: Deal, state?: Record<string, unknown>): boolean; // 同 DealSpec.accept
  final?(results: DealResult[]): DealResult[];                // 汇总处理
}
```

- 脚本运行在 hayato/bench 的沙箱（独立 Worker/子进程、无网络、无文件、超时 1s/次、禁 `eval` 以外的宿主访问）；**不是 Python 语法**，redeal 脚本迁移需改写（已在对标文档声明）。
- 不在 `bridge-deal` 包内执行任意代码（包保持纯函数、可预测）。

## 8. 与引擎/站点的契约

- `bridge-engine` 仲裁通过 `SamplerPort`（§2）调用；包不反向依赖 engine。
- 站点发牌面板：`predeal` 从 UI 的“固定牌”生成；`seats` 由用户的 HCP/花色/牌型条件 + 预设模板生成（模板定义在 hayato `src/lib/core/practice/deal-templates.ts`，生成 `Constraint` 后交给本包）。
- `DealResult.seed` 与 `DealSpec`（序列化 JSON，去掉 `accept` 函数）一起写入 `practice_sessions`，供回放与“换 EW 体系重开同一副牌”。

## 9. 测试清单（与 `../04-testing.md` §1 A/C/I 对应）

| 类别 | 内容 |
| --- | --- |
| 校验 | 各类 `DealSpecError`（固定牌冲突、超 13、predeal 语法、duplicate 牌、非法 maxAttempts/seed、zod 路径）；`predeal` 与 `fixedCards` 混用合并 |
| 确定性 | 同 seed + 同 spec → `deal` 深等 + `attempts` 等；不同 seed → 不同（固定例）；`generateDeals` 顺序无关（逐副 seed 独立）；`fork` 语义 |
| 正确性 | 任何返回的牌满足每个座位约束（`evaluate` 为真）+ 固定牌归属正确 + 完整 52 张/13 张；属性测试随机 spec 500 例 |
| 分布 | 无约束时 10 万副：每张牌在各座位频率 ≈ 1/4（卡方检验，p>0.01 阈值留宽松容差）；HCP 均值和方差接近理论值；与 endplay/redeal 的 `bench-redeal`（阶段 2，CI 可选，缺环境 skipped） |
| 失败路径 | 不可能约束（如某座位 30-31 点且其余三家各 0 点等）→ `DealUnsatisfiableError`，`hint` 非空且指向最可能原因；`maxAttempts` 边界（=1、极大值）；`accept` 恒 false 时报错 |
| 性能 | 典型约束 ≥ 1000 副/秒；不可能约束在 20 万次尝试内报错 < 1.5s；`onAttempt` 回调不改变结果 |
| 模糊 | 随机生成合法 spec（约束随机组合、固定牌随机）不崩溃、要么返回合法牌要么抛 `DealUnsatisfiableError` |
| 边界 | 固定 51 张牌 → 1 次尝试必成功；固定 52 张（每座 13）→ 0 约束必成功；某座位固定 13 张且约束不满足 → 1 次尝试即失败并报错 |

## 10. 未决与假设

- `preferBalanced` 的具体权重与算法阶段 2 定（需先有基线黄金集，避免污染阶段 1 语料）。
- `explainDealFailure` 的统计诊断会重跑采样，调用方需注意耗时（默认上限 5000 次；可由 `attemptLimit` 调整）。
- `accept` 谓词不参与 `DealSpec` 序列化（记录里只存 `dealSpec` 的纯 JSON 部分）；回放同一副牌用存储的 `deal` 而不是重新采样。
- 脚本钩子的沙箱实现（`quickjs-emscripten` vs Node `vm`）留在 hayato 侧选型，包内只定义接口。
