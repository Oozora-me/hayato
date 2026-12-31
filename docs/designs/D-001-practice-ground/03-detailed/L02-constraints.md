---
id: PD-L02
title: 练习场详细设计 L02 — 约束系统（@hayato/bridge-constraints）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L02 约束系统（`@hayato/bridge-constraints`）

> 上位：`../02-architecture.md` §2.1–2.3、`../04-testing.md` §1。约束系统是**发牌条件、规则 requires、shows/denies 描述、体系静态校验**四者的公共语言——同一套求值器，避免四处各写一套语义。

## 1. 职责与非职责

- 职责：约束表达式的类型与数据模型；硬求值 `evaluate`；软分 `scoreSoft`；人类可读描述 `describe`；取反/规范化；Shape 模式解析；evaluator 注册表（hcp/controls/ltc/…）；命名约束引用与环路检测。
- 非职责：发牌（`bridge-deal`）、体系规则（`bridge-system`）、叫品投影（`bridge-engine`）、可满足性分析（`bridge-analysis`）。

## 2. 数据模型

```ts
export type SeatRef = "self" | "partner" | "lho" | "rho" | "N" | "E" | "S" | "W";
export type Constraint =
  | { kind: "true" }
  | { kind: "false" }
  | { kind: "and"; of: Constraint[] }        // 空数组 = true
  | { kind: "or";  of: Constraint[] }        // 空数组 = false
  | { kind: "not"; of: Constraint }
  | { kind: "hcp"; min?: number; max?: number }
  | { kind: "suitLength"; suit: Suit; min?: number; max?: number; sharp?: boolean }
  | { kind: "shape"; pattern: string }       // 见 §6
  | { kind: "holds"; cards: Card[]; all?: boolean } // 默认 all=true（全有）；all=false 表示“任一”
  | { kind: "eval"; name: string; min?: number; max?: number; args?: Record<string, number | string> }
  | { kind: "ref"; name: string }            // 引用命名约束（体系/模板/共享子树参数）
  | { kind: "seat"; seat: SeatRef; of: Constraint }; // 约束作用到其他座位（发牌条件/搭档推断）
```

约束的**默认作用域是“当前求值手牌”（self）**；`seat` 只用于发牌 spec 与推断面板展示跨座位的约束（引擎求 `requires` 时只对 `self` 求值，遇到 `seat` 则由上下文提供对应座位约束的既定结果，见 L05）。

**硬性校验**（`validateConstraint`，在任何入口先跑）：

| 字段 | 规则 |
| --- | --- |
| `hcp.min/max` | 整数，0 ≤ min ≤ max ≤ 37 |
| `suitLength.min/max` | 整数，0 ≤ min ≤ max ≤ 13 |
| `shape.pattern` | 满足 §6 语法；解析失败报 `INVALID_SHAPE` |
| `holds.cards` | 合法牌张（`AKQJT98765432` + `SHDC`），无重复 |
| `and/or.of` | 数组，长度上限 64，递归深度上限 16 |
| `eval.name` | 必须已在注册表注册（求值时查） |
| `ref.name` | 由 `EvalContext.refs` 提供；引用环路检测 |

所有错误抛 `ConstraintError`（`code`: `INVALID_RANGE` / `INVALID_SHAPE` / `UNKNOWN_EVALUATOR` / `UNKNOWN_REF` / `REF_CYCLE` / `DEPTH_EXCEEDED`），**不做隐式纠正**。

## 3. HandView（求值视图）

```ts
export interface HandView {
  readonly seat: Seat | null;
  length(suit: Suit): number;          // 0..13
  has(card: Card): boolean;
  hcp(): number;                       // A4 K3 Q2 J1
  lengths(): [number, number, number, number]; // S,H,D,C
  shapeSorted(): [number, number, number, number]; // 降序
  cardCount(): number;                 // 恒为 13（发牌完整手牌）
}
export function handView(hand: Hand, seat?: Seat): HandView;
export function handViewFromCards(cards: readonly Card[], seat?: Seat): HandView; // 测试用
```

实现：内部用 52 位位掩码（BigInt 或 `Uint8Array`）缓存 `has`；`hcp`/长度在构造时预计算。只依赖 `@hayato/bridge-core`。

## 4. 硬求值 `evaluate`

```ts
export interface EvalContext {
  refs?: Record<string, Constraint>;
  registry?: EvaluatorRegistry;
  weights?: SoftWeights;
}
export interface EvalResult { ok: boolean; violations: Violation[] }
export interface Violation { path: string; kind: string; message: string; distance?: number }

export function evaluate(c: Constraint, hand: HandView, ctx?: EvalContext): EvalResult;
export function matches(c: Constraint, hand: HandView, ctx?: EvalContext): boolean; // evaluate().ok 的快捷方式
```

语义（逐条）：

- `and`：全部 `true` 才为真；`violations` 收集所有失败分支（**不短路**，便于诊断与软分；热路径可用 `matches` 短路）。
- `or`：任一为真即真；全失败时收集各分支的第一条 violation。
- `not`：`!evaluate(of).ok`。
- `hcp`：`min ?? 0 ≤ hand.hcp() ≤ max ?? 37`。
- `suitLength`：`min ?? 0 ≤ hand.length(suit) ≤ max ?? 13`。
- `shape`：`matchShape(pattern, hand.lengths())`（§6）。
- `holds`：`all !== false` 时所有牌都在手中；`all === false` 时至少一张在手中。
- `eval`：查注册表取数值 `v`，判断 `min ≤ v ≤ max`（缺省视为 ±∞）。
- `ref`：解析后求值（带解析缓存，环路报错）。
- `seat`：由调用方在 `EvalContext` 提供该座位的 `HandView`；若不可得，抛 `SEAT_UNAVAILABLE`（**不允许静默视为 true**）。

复杂度 O(约束节点数)，无分配热路径（`violations` 仅在需要时收集）。

## 5. 软拟合 `scoreSoft`

软分只在**硬匹配完全落空**时使用（L05）。返回 `0..1`，1 表示完全满足。

```ts
export interface SoftWeights {
  hcpPerPoint: number;        // 默认 0.8
  lengthPerCard: number;      // 默认 0.35
  shapePerCard: number;       // 默认 0.35
  missingCard: number;        // 默认 1.0
  notInnerHit: number;        // 默认 0.1（被否认条件被满足时的分数上限）
  notSharpStart: number;      // 默认 0.5（not 进入惩罚的起点）
  notSharpEnd: number;        // 默认 0.9（not 达到最低分的终点）
  countSharpSigma: number;    // 默认 0.6（sharp 可数门槛的高斯 σ）
  evalPerUnit: number;        // 默认 1.0（eval 通用每单位衰减）
}
export const DEFAULT_SOFT_WEIGHTS: SoftWeights;
export function scoreSoft(c: Constraint, hand: HandView, ctx?: EvalContext): SoftScore;
export interface SoftScore { score: number; worst: Violation | null }
```

**原子罚分**（penalty = clamp(距离 × 权重, 0, 1)；score = 1 − penalty）：

| 原子 | score 计算 |
| --- | --- |
| `hcp` | 距离 = `max(0, min−v, v−max)`，每 1 点乘 `hcpPerPoint`（1 点差 → 0.8） |
| `suitLength`（非 sharp） | 距离 = 同上的张数差，乘 `lengthPerCard`（1 张差 → 0.35） |
| `suitLength`（`sharp: true`） | 满足为 1；不满足为 `exp(−0.5·(gap/σ)²)`，σ = `countSharpSigma`（7 张对“≥8 张”门槛 → ≈0.25，防止靠软分越过门槛） |
| `shape` | 到目标长度多重集的**最小 L1** 距离（允许排列） × `shapePerCard` |
| `holds` | 缺牌数 × `missingCard`（`all:false` 时“一张都没有”按缺牌数算到全部） |
| `eval` | 距离 = 越界量 / 单位（注册表可给 `unit`）；× `evalPerUnit`；注册表可提供自定义 `soft(hand)`，优先用之 |
| `true` / `false` | 1 / 0 |
| `ref` | 展开后递归 |

**组合规则**（score 空间）：

- `and`：**各分支相乘**（`∏ score_i`）——每个未满足项都拉低总分；
- `or`：**取最大**（`max score_i`）；
- `not`：对内部 score 做**锐化**——
  - inner ≤ `notSharpStart`(0.5) → 1.0；
  - inner ≥ `notSharpEnd`(0.9) → `notInnerHit`(0.1)；
  - 中间线性插值：`1 − (inner − 0.5) / (0.9 − 0.5) × 0.9`。
  语义：确认命中被否认条件是“几乎违背”；只是接近被否认条件不重罚。

`worst` 记录贡献最大的 violation（取 penalty 最大者），用于 UI 展示“最差的是哪一条”。权重来自 `SoftWeights`，引擎把 `EngineConfig.softWeights` 传入（`../02-architecture.md` §2.3.5）。**本模块不存配置**。

## 6. Shape 模式

按 **S,H,D,C 顺序**匹配长度；语法：

```
pattern  := group+
group    := digit+ | "(" digit+ ")"
digit    := "x" | "0".."9"
这样限制：所有 group 的 token 总数为 4；每个 token 是 0..13 的整数或 x（通配任意 0..13）。
```

- 无括号：按 SHDC 固定顺序（`"4333"` = S4 H3 D3 C3；`"x52x"` = H5 D2，S/C 任意）。
- 括号：组内 digit 可**任意排列**（`"(4333)"` = 任意花色为 4,3,3,3；`"(54)xx"` = 任意两门为 5、4，另两门任意；`"(4441)"` 同理）。
- 大小写不敏感；`x` 也可写作 `*`。长度数字可能两位数（`10xx`? 不支持；`10` 写作 `Tx` 约束，因为长度 10 用 `(10)` 不支持——文档明确：10–13 用 `x` + `suitLength` 表达）。**示例合法**：`4333`、`(4333)`、`x55x`、`(54)xx`、`(65)xx`、`x5x5`。

> 注：不承诺兼容 redeal `Shape` 的 `T/J/Q/K` 子模式语义；差异由 `../02-architecture.md` §2.1.1 的「> redeal」对照表覆盖（阶段 2 脚本表达式可用 `eval` 组合等价表达）。

```ts
export function parseShape(pattern: string): ShapeMatcher; // 非法抛 INVALID_SHAPE
export function matchShape(pattern: string, lengths: readonly [number, number, number, number]): boolean;
```

匹配算法：把每个 group 视为一个长度多重集，按组顺序与花色的分组排列做**回溯**，每个 token 用 `x` 域 0..13 或定值；总复杂度 ≤ 4! × 域大小，最坏可接受（单次调用微秒级）。实现前可先枚举每组的去重排列清单（缓存于 `parseShape` 返回值）。

## 7. 描述与取反

```ts
export function describe(c: Constraint, ctx?: { refs?: Record<string, Constraint>; registry?: EvaluatorRegistry }): string;
export function negate(c: Constraint): Constraint;   // 只做双否定消去与 not 包裹
export function toNnf(c: Constraint): Constraint;    // 否定下推（De Morgan；数值区间取反保留 not 包装）
export function simplify(c: Constraint): Constraint; // and/or 拍平、去重、true/false 吸收
```

`describe` 输出中文，供 UI 与 LLM prompt 共用，示例：

- `hcp {min:15,max:17}` → `15-17 点`
- `hcp {min:12}` → `12 点以上`
- `suitLength {suit:'S',min:5}` → `黑桃 5 张以上`
- `shape {pattern:'(4333)'}` → `牌型 4333 或任意排列`（或用 `(4333) 常见均型`）
- `and [hcp 15-17, shape (4333/4432/5332)]` → `15-17 点且均型`
- `not(holds ['SA'])` → `没有 ♠A`

描述文本只在实现里产一次，测试用快照冻结；后续改措辞需评审 diff。

## 8. Evaluator 注册表

```ts
export interface EvaluatorDef {
  name: string;
  unit?: number;                         // 越界 1 单位 = 多少（默认 1）
  evaluate(hand: HandView, args?: Args): number;
  describe(args?: Args): string;
  soft?: (hand: HandView, targets: {min?: number; max?: number}, args?: Args) => number; // 可选覆盖
}
export interface EvaluatorRegistry {
  get(name: string): EvaluatorDef | undefined;
  register(def: EvaluatorDef): void;
  names(): string[];
}
export function createRegistry(extra?: EvaluatorDef[]): EvaluatorRegistry;
```

内置（阶段 1）：`hcp`、`controls`（A=2,K=1）、`quickTricks`（AK、KQ 等组合按常用定义）、`ltc`（输张数）、`losersTotal`?（如需）、`top3`（AKQ 点数）、`distPoints`（牌型点）、`lengthPoints`、`ruleOf20`、`ruleOf15`、`ruleOf26`、`totalPoints`。每个内置 evaluator 都有一个正例、一个边界例、一个描述快照测试。**新增 evaluator 不改引擎**：在注册表注册 + 体系 DSL `evals` 里引用即可。

## 9. 与发牌器/引擎的契约

- `bridge-deal` 只接受 `Constraint`（或 spec）；逐手盘 `evaluate` 过滤，**绝不自行解释约束字段**。
- `bridge-engine` 对 `rule.requires` 用 `evaluate`（硬匹配）/ `scoreSoft`（软拟合）；对 `shows/denies` 只是存储并累计为 `Constraint[]`，跨座位求值由 L05 的 `ConstraintContext` 提供 `HandView` 或降级为展示文本。
- `bridge-system` 的 `validateSystem` 调用 `validateConstraint`；`bridge-analysis` 对 `Constraint` 做采样/Z3 编码。

## 10. 测试清单（与 `../04-testing.md` §1 对应）

| 层 | 内容 |
| --- | --- |
| 单测 | 每个原子 + 组合的硬求值正/反/边界；`validateConstraint` 各类非法输入错误码；`describe` 快照；`negate/toNnf` 性质（`evaluate(toNnf(c)) == !evaluate(c)` 对任意抽样手牌 + 随机约束成立） |
| 小域穷举 | `hcp` 0..37 逐值；`suitLength` 0..13 逐值；4 花色长度组合（4 门总 13 张的小样本）形状匹配穷举 |
| 性质测试 | `and` 交换/结合；`or` 幂等；`scoreSoft` 在 [0,1]；硬命中 ⇒ `scoreSoft == 1`；`scoreSoft` 单调性（HCP 越界越大分数不升） |
| 差分 | 同一约束翻译为 endplay/Dealer 表达式，随机手牌 ≥ 1000 例比较硬求值结果（阶段 2/CI 可选，缺环境 skipped） |
| 性能 | 单约束 `evaluate` p95 < 50µs（Node）；`parseShape` 微基准 |

## 11. 未决与假设

- `shape` 对 10–13 长度的写法仅通过 `suitLength` 表达；如果需要更紧凑的扩展语法，在阶段 2 由使用反馈决定。
- Evaluator 的 `unit` 取值（如 controls 1 个=1 单位）在阶段 1 先按 1 处理，调参流程可再标定（`EngineConfig.softWeights`）。
- `SeatRef` 之外的“谁按体系谁不按体系”约束作用域由 L05 管，本包不管。
