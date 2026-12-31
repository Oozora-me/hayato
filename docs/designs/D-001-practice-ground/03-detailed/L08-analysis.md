---
id: PD-L08
title: 练习场详细设计 L08 — 体系质量分析与 Z3 集成（@hayato/bridge-analysis）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L08 体系质量分析与 Z3 集成（`@hayato/bridge-analysis`）

> 上位：`../02-architecture.md` §3（包清单），`../04-testing.md` §1（验证，第 3 条「体系智能分析」），`../01-requirements.md` 决策 D27 / D29 / D41。
> 本文是**实现级**设计：Z3 怎么接、编码成什么、判定哪些问题、超时怎么降级、怎么测。

## 1. 目标与非目标

**目标**

- 在 `validateSystem` 的**结构校验**（schema、重复、悬空、循环、缺 Alert、shows/denies 直接矛盾）之外，查出**语义层**的问题：
  1. `conflict`：同一节点内**同优先级**两条规则可被同一手牌同时命中（配置错误，运行时会抛 `SystemConflictError`）；
  2. `gap`：一个声明"穷尽"的节点里，存在手牌不满足任一规则（覆盖缺口）；
  3. `unreachable`：某节点在路径条件约束下不可能到达（条件互相矛盾）。
- 每一条结论都给**可复现的证据**：要么是反例手牌，要么是 UNSAT 核（哪几条条件冲突），并且区分「确定（Z3 SAT/UNSAT）」与「启发式（采样只给样例，没找到不等于没有）」。
- 后端可插拔：Z3（精确，Node / 服务端 / CLI）+ 采样（快速，降级 / 浏览器）。

**非目标**

- 不改体系、不在实时叫牌路径上调用、不评价叫牌水平（那是语料门禁与 IMP 基准的事）。
- 不证明「规则符合桥牌约定」——那需要人（用户逐条确认清单）。
- 不为「未声明覆盖」的节点报错：节点是否要求穷尽由声明决定（见 §4）。

## 2. 为什么 Z3 正式集成而不是「可选一提」

- 采样有**系统性漏报**：窄区间（如 `hcp: [20,21]` 均型 + 指定 2 张牌）在 2000 次抽样里可能一个都采不到，冲突/缺口会被误判为"没有"。
- 冲突与覆盖是**有限域可判定**问题：每座位 13 张、每花色 13 张、HCP 有限 → Z3 给出的是确定的 SAT/UNSAT 与模型，不是概率结论。
- 用户明确要求（D41）：**集成 Z3**，把「我们自己生成的体系有哪些不合理/冲突」做成可点开看反例的工具。
- 成本可控：只在 `bridge-analysis` 里**动态导入**，只在 Node 侧（服务端路由 / CLI）跑，**不进浏览器 bundle、不进阶段 1 运行时**。

## 3. 依赖与运行位置

| 项 | 决定 |
| --- | --- |
| 包 | `z3-solver@5.5.0`（exact pin；MIT；Node ≥ 16；自带 `node` 与 `browser` 入口；npm unpacked ≈ 41MB） |
| 谁依赖 | 仅 `@hayato/bridge-analysis`；写在它的 `dependencies`，不进 `bridge-core/constraints/system/engine` |
| 导入方式 | `smt/z3.ts` 内 `const { init } = await import("z3-solver")`（Z3 初始化是异步的），进程内单例 `init()` 缓存 |
| Next 配置 | `next.config.ts` 加 `serverExternalPackages: ["z3-solver"]`，避免被服务端打包器处理 |
| 浏览器 | **不打包** `bridge-analysis` 的 `smt/` 入口；编辑器要精确分析时调服务端接口；接口不可用时本地采样 |
| API 路由 | `POST /api/practice/systems/[id]/analyze`，body `{ version?: number; smt?: boolean }` |
| API 权限 | 仅**体系所有者与管理员**；公开体系的匿名访客**不**提供分析（防止陌生人拿服务端算力跑 Z3）；复用现有 `hitRateLimit` |
| 限流与预算 | 每次请求总预算 `budgetMs` 默认 20s、单查询 `timeoutMs` 默认 1.5s；超时降级不报错 |
| CLI | `bridge-bench analyze-systems --system <file.yaml> [--smt] [--json] [--fail-on error]`；CI 用 |
| 许可 | z3-solver 与 Z3 均为 MIT，可随服务端部署 |

绝不把 Z3 类型泄漏到公共 API：`analyzeSystem` 的输入输出只有我们自己的类型（`AnalysisReport`、`AnalysisFinding`、`SmtBackend` 接口）。

## 4. 判定对象与节点域（domain）

分析的最小单元是**节点**（由 `stateKey` 定位，可能是展开后的共享子树实例）。每个节点有两个层次的条件：

- **节点域 `D(node)`**：在什么手牌集合上讨论这个节点的规则。
  - 公理 `AX`：4 个座位 × 52 张牌，每张牌恰好属于 1 个座位，每座位 13 张。
  - 路径条件：从根到该节点路径上每一步的叫品对应的 `requires`（座位按行牌方绑定），按座位累积。
  - 节点 `when`：叫牌事实（不涉及手牌，通常恒真；有手牌相关条件才加入）。
  - 若路径展开/角色绑定超出可编码范围（未知模板、动态引用）→ 域降级为 `AX ∧ 节点 when`，报告里 `domain: "local"`，该节点的结论全部降级为 `conclusive: false`。
- **节点声明 `coverage`**：
  - `exhaustive`（默认）：要求规则覆盖整个 `D(node)`；`gap` 报 `error`。
  - `partial`：节点明确不要求穷尽（例如某些"弱牌不应答"的分支）；`gap` 只报 `info`，不阻塞保存。
  - 缺失 `coverage` 字段按 `exhaustive` 处理，编辑器首次保存时提示补全或确认默认。

## 5. Z3 编码

### 5.1 变量与公理

对每个座位 `s ∈ {N,E,S,W}`、每张牌 `c ∈ 52`：布尔变量 `hold[s][c]`。

```
AX: 对每张牌 c:  PbEq([ (hold[N][c],1), (hold[E][c],1), (hold[S][c],1), (hold[W][c],1) ], 1)
    对每个座位 s: Sum_{c} If(hold[s][c], 1, 0) == 13
```

（`PbEq` 是 Z3 的伪布尔"恰好 n 个为真"，一张牌 4 个变量恰好 1 个为真。）

派生表达式（不落成变量，直接 inline 到公式）：

```
len(s, suit) = Sum_{rank∈suit} If(hold[s][rank+suit], 1, 0)
hcp(s)       = Sum_{c} If(hold[s][c], HCP(c), 0)
```

### 5.2 `Constraint` → 公式（对照 L02 §2 的 `Constraint` 类型）

| `Constraint.kind` | 编码 | 可编码 |
| --- | --- | --- |
| `true` / `false` | `BoolVal(true/false)` | 是 |
| `and` / `or` / `not` | `And / Or / Not` | 是 |
| `hcp {min,max}` | `len(hcp(s), min, max)`（缺 min = 0，缺 max = 37） | 是 |
| `suitLength {suit,min,max}` | `len(s,suit) ∈ [min,max]` | 是 |
| `shape {pattern}` | 按 L02 §6 的 Shape 语法展开成 4 门长度的析取（`(4333)` 是 4 种排列；`balanced` 展开成 `{4333,4432,5332}`） | 是 |
| `holds {cards, all}` | `all` → `And(hold[s][c])`；`all=false` → `Or(hold[s][c])` | 是 |
| `eval {name,min,max}` | 查注册表的 `smt` 编码器（见 `../02-architecture.md` §2.3） | 视 name 而定 |
| `ref {name}` | 查 `refs` 展开成目标约束再编码；环/未定义 → 不可编码 | 视目标而定 |
| `seat {seat, of}` | 把 `s` 换成解析后的绝对座位再编码（`self/partner/lho/rho` 相对当前行牌方或发牌座位） | 是 |

**约束求值器与编码器必须同义**：`bridge-constraints` 的注册表每项除 `{ eval, describe }` 外可带 `{ smt?: (ctx) => SmtExpr }`。`bridge-analysis` 只消费这个注册表接口，不为 Z3 单独定义一套约束语义。

### 5.3 注册表项与能否编码

| evaluator | 是否可编码 | 说明 |
| --- | --- | --- |
| `hcp` | 是 | 线性 |
| `controls` | 是 | A=2,K=1 线性计数 |
| `top3` / `topHonors` | 是 | 按每门顶张计数，线性 |
| `quickTricks` | 是 | 每门取 `min(2, ...)`，分段线性，可表达 |
| `ltc` | 是（需版本化） | 失张按每门长度与顶张算，展开成按门的 case；与 `describe` 文案必须一致 |
| 其他自定义/作者脚本 evaluator | **否** | 标 `encodable: false`；相关查询回退采样并注明 |

### 5.4 模型解码

Z3 `model` → 每座位取出 `hold[s][c] == true` 的 13 张 → `formatHand()` 成 PBN 手牌。

**解码回声校验（必做）**：拿到反例手牌后，用 `bridge-constraints` 的 `evaluate` 在原约束上再算一遍，必须满足；不满足说明编码器失真，本次结果丢弃并报 `ENCODER_MISMATCH`（测试中当失败处理）。这一步把「Z3 说 SAT」与「我们的约束求值器也认为它满足」对齐。

## 6. 三类判定与对应的 Z3 查询

| 判定 | 公式 | 结果含义 | 反例/证据 |
| --- | --- | --- | --- |
| `conflict` | `D(node) ∧ requires_p ∧ requires_q`（`p,q` 同节点**同优先级**、模式/`when` 兼容） | SAT → 存在一手牌同时命中两条；UNSAT → 不冲突 | SAT 的模型（该手牌）+ 两条规则 id |
| `gap` | `D(node) ∧ ¬(∨_i requires_i)`（只取 `encodable` 的规则；若该节点有**不可编码**规则则 skip，标 `inconclusive`） | SAT → 有手牌落在所有规则之外；UNSAT → 已覆盖 | SAT 的模型（未覆盖手牌） |
| `unreachable` | `¬D(node)`，用 `assert_and_track` 给路径每条条件命名 | UNSAT → 节点不可达；用 `unsat_core` 指出哪几条路径条件矛盾 | unsat core 里的条件/规则 id |

**`conflict` 只看同优先级**：不同优先级同时命中是正常设计（高优先级优先），不报。同优先级比较的是整数值一致（含都缺省为同一默认优先级）。

**`gap` 的诚实边界**：若节点存在无法编码的规则（作者脚本、外部 evaluator），`gap` 只能是"在已编码子集上"的结论 → 标 `conclusive: false` 并附 `skippedRules`。

**`unreachable` 的噪声**：预留分支、`when` 永远不成立的规则是正常的。报 `warn`，编辑器显示为灰，不阻塞保存；CI 门禁不把 `unreachable` 算失败，除非不在白名单。

## 7. 流程、预算与降级

```
输入：LoadedSystem（已展开、已通过结构校验）+ 选项 { smt: boolean; budgetMs?; timeoutMs?; signal? }
 1. 收集节点：每个 unique stateKey 一个节点（共享子树按实例的角色绑定展开）。
 2. 对每个节点：解析域（AX + 路径条件 + 节点 when）→ 规则列表（按优先级、分组）。
 3. 生成查询队列：
      - 同优先级组内两两 conflict（组大小 n → n·(n-1)/2，n>12 时限流并标 skipped）
      - 每个 exhaustive/partial 节点一个 gap
      - 每个节点一个 reachability（可选，默认开）
 4. 依次求解（单 Z3 context，串行；单查询 timeoutMs，总预算 budgetMs）：
      - sat + model → 解码 → 回声校验 → finding（conclusive: true, method: "smt"）
      - unsat → 无 finding（conclusive: true）
      - unknown / timeout / 预算耗尽 → 记 stats，不产生 finding（或降级采样）
 5. 采样补充（smt=false 或 Z3 不可用，或精确查询超时）：
      采样后端在该节点上跑，找到的反例 finding 标 method: "sampling"、conclusive: false
 6. 输出 AnalysisReport
```

**降级规则（硬性）**

- 动态导入失败 / `init()` 失败 → `smt` 自动降级为采样，报告顶部 `degraded: "smt-unavailable"`，**不抛错**。
- 单个查询超时 → 该查询标 `inconclusive`，若采样有反例则附上（method: sampling）。
- `budgetMs` 耗尽 → 剩余查询标 `skipped: "budget"`，已完成的照常输出。
- **绝不把超时/unknown 说成"没问题"**：报告的 `stats` 明确列出 `sat/unsat/unknown/timeout/skipped` 计数。

**缓存**：key = `sha256(systemId:version:analyzerVersion)`；服务端进程内 LRU（≤ 64 项，只存 `AnalysisReport`）。`analyzerVersion` 常量随编码器/判定逻辑变更递增；体系保存时 `version++` 自然失效。不落库。

## 8. 输出模型

```ts
export type FindingKind = "conflict" | "gap" | "unreachable" | "missingAlert";
export type FindingSeverity = "error" | "warn" | "info";

export interface AnalysisFinding {
  nodeKey: string;
  kind: FindingKind;
  severity: FindingSeverity;
  ruleIds: string[];                    // 涉及的规则 id（conflict 两条、gap 为该节点规则、unreachable 为路径上的规则）
  exampleHand?: string;                 // PBN 手牌（"A K Q ... . ..."），conflict/gap 的 SAT 模型
  evidence?: { kind: "model" | "unsat-core" | "sample"; detail: string };
  explanation: string;                   // 人类可读一句，例如 "R_2NT 与 R_2C 在 均型 20-21 HCP 时同时命中"
  method: "smt" | "sampling" | "static";
  conclusive: boolean;                   // smt 的 SAT/UNSAT 才为 true
}

export interface AnalysisReport {
  findings: AnalysisFinding[];
  skipped: { nodeKey: string; reason: "unencodable" | "budget" | "timeout" | "tooManyRules"; detail?: string }[];
  stats: { nodes: number; queries: number; sat: number; unsat: number; unknown: number; timeout: number; ms: number };
  degraded?: "smt-unavailable" | "smt-timeout";
  analyzerVersion: number;
  cached?: boolean;
}

export interface AnalyzeOptions {
  smt?: boolean;            // 默认 false：调用方显式开 Z3（服务端路由默认 true，浏览器默认 false）
  budgetMs?: number;        // 默认 20_000（CLI 可 0 = 不限）
  timeoutMs?: number;       // 默认 1_500
  signals?: AbortSignal;
  includeUnreachable?: boolean; // 默认 true
  sampling?: { samples?: number; maxPerNode?: number }; // 默认 2_000
}

export interface SmtBackend {
  solve(query: SmtQuery): Promise<SmtResult>; // sat(model) | unsat(core) | unknown(timeout)
}

export function analyzeSystem(loaded: LoadedSystem, opts?: AnalyzeOptions): Promise<AnalysisReport>;
export function analyzeSystemSync(loaded: LoadedSystem, opts?: AnalyzeOptions): AnalysisReport; // 仅采样（浏览器）
export function createZ3Backend(): Promise<SmtBackend>; // 动态导入 z3-solver，仅 Node
```

**严重级约定**

| kind | severity | 阻塞保存 / CI 失败 |
| --- | --- | --- |
| `conflict` | error | 是 |
| `gap`（exhaustive 节点） | error | 是 |
| `gap`（partial 节点） | info | 否 |
| `unreachable` | warn | 否（除白名单外列 CI 报告） |
| `missingAlert` | warn | 编辑器保存时提示（结构校验已有，不重复在 Z3 里做） |

## 9. 服务端接口与 UI 交互（对接 P02/P03）

- `POST /api/practice/systems/[id]/analyze`
  - 鉴权：所有者或管理员；其他人 403。限流：复用 `hitRateLimit`（按用户）。
  - 输入 `{ version?: number; smt?: boolean }`；未给 version 用最新版本。
  - 返回 `AnalysisReport`（200）。Z3 不可用或预算超时返回 200 + `degraded`，不返回 5xx。
- 编辑器侧：点「分析」→ 加载态 → 按 `nodeKey` 把 findings 挂到树节点（红=conflict、黄=exhaustive gap、灰=unreachable、橙=missingAlert）；点击 finding 展开 `exampleHand` 与 `explanation`，并高亮涉及的那两条规则。
- 保存前：仍只跑结构校验（快）；分析是显式动作，不阻塞编辑保存。预置体系发布前由管理员/CI 跑 `--smt --fail-on error`。

## 10. 测试设计（逐功能自测，D26）

| 层 | 内容 |
| --- | --- |
| 编码器单测 | 每个 `Constraint.kind` 至少一正一反：SAT 的模型解码后 `evaluate` 必须为 true；UNSAT 的用已知不可能条件。`suitLength`/`shape`/`hcp`/`holds`/`seat` 边界（0、13、37）。 |
| 已知坏体系 fixture | 手写 6 个小体系：同优先冲突、exhaustive gap、partial 节点 gap 不报错、路径矛盾不可达、缺 Alert、完全正常。断言 findings 的 kind/ruleIds/severity 精确匹配。 |
| 差分：Z3 vs 穷举 vs 采样 | 小域（仅 2 门花色、长度和 ≤ 6、HCP ≤ 5）穷举全部合法手牌，和 Z3 判定、采样结果对照：Z3 必须与穷举逐项一致；采样只允许"漏报"不允许"误报"。 |
| 回声校验 | 构造一个**故意写错**的编码器（测试替身）→ 回声校验必须抛 `ENCODER_MISMATCH`，证明防护有效。 |
| 降级 | `smt: false`；`createZ3Backend` 失败 stub；`timeoutMs: 1`；`budgetMs: 0`；`AbortSignal` 中止 → 都不抛错，`degraded/skipped` 字段正确。 |
| 缓存 | 同版本两次调用 → 第二次 `cached: true` 且结果相等；version++ 后重新计算。 |
| 边界 | 非浏览器依赖：静态扫描断言前端模块（`src/app/**/page.tsx`、`src/components/**`）不 import `@hayato/bridge-analysis/smt`；Node 测试里才导入。 |
| 性能 | M 系列：单节点 < 30 条规则、全量查询 p95 < 2s；单查询 p95 < 300ms；服务端总预算不超 20s。 |
| CI 门禁（阶段 3 起） | 预置体系 `bridge-bench analyze-systems --smt --fail-on error`：conflict=0、exhaustive gap=0。结果进 CI 日志，回归即失败。 |

## 11. 风险与边界

- **可编码子集**：作者自定义 evaluator / 动态 `ref` 不可编码 → 这些节点只给采样结果，报告标 `conclusive: false`；不夸大"已证明无问题"。
- **域推导依赖路径展开**：共享子树按角色绑定后的条件要能展开成绝对座位约束，否则域退化 `local`；这是阶段 3 编辑器与引擎共同依赖的 `stateKey`/展开器的质量点。
- **查询爆炸**：同优先级组 n 大时两两配对是 O(n²)；超过 12 条直接标 `skipped: tooManyRules`（实践中一个优先级组很少超过 5 条）。
- **依赖体积**：`z3-solver` unpacked 41MB，只进服务端与 CI；不影响浏览器首屏。CI 缓存 `node_modules`。
- **版本**：exact pin `5.5.0`；升级 Z3 需要重跑全部编码器测试与差分测试，并在 `analyzerVersion` 递增。

## 12. 决策与变更记录

| 日期 | 变更 | 依据 |
| --- | --- | --- |
| 2026-12-31 | 初稿：确定 Z3 为 `bridge-analysis` 正式后端（Node/服务端/CLI），采样作降级与浏览器后端；给出编码、三类判定、预算与降级、输出模型、测试设计 | 用户要求（D41） |
