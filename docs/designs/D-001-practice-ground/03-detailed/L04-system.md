---
id: PD-L04
title: 练习场详细设计 L04 — 叫牌体系模型与校验（@hayato/bridge-system）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L04 叫牌体系模型与校验（`@hayato/bridge-system`）

> 上位：`../02-architecture.md` §2.2（规则森林 + 共享子树 + 规范状态键）、§2.6、§3，`../04-testing.md` §1。本包定义**体系怎么表达、怎么加载、怎么在某个叫牌局面里选出情境**；决策、软拟合、派生 denies 与仲裁在 `bridge-engine`（L05），冲突/覆盖的深度分析在 `bridge-analysis`（L08）。

## 1. 职责与非职责

- 职责：`SystemDoc` 模型与 zod schema；叫牌模式 `pattern` 的语法/编译/匹配/特异性；`CallFacts`（叫牌事实）求值；体系的加载 `loadSystem`（模板展开、索引、结构校验）与 `resolveContext`；`validateSystem` 结构校验；`stateKeyOf`；配置与约定叫开关的生效合并（`overrides`）；YAML/JSON 导入导出；预置体系数据模块。
- 非职责：手牌约束的语义（L02）、决策与候选/软分/仲裁（L05）、深层冲突与覆盖分析（L08）、持久化与权限（P01/P02）。

依赖：`@hayato/bridge-core`、`@hayato/bridge-constraints`，以及 `yaml`（仅 import/export 用，纯 JS）。

## 2. 数据模型（`SystemDoc`）

```ts
export type ConfigValue = boolean | number | string;

export interface SystemDoc {
  schemaVersion: 1;
  id: string;                      // slug 样式（小写字母/数字/-），全局唯一语义由站点层保证
  name: string;
  description?: string;
  version: number;                 // 站点层保存时递增；预置体系由代码/种子带版本
  config?: Record<string, ConfigValue>;       // 体系参数默认值（如 nt_with_5m: false）
  conventions?: Record<string, ConventionDef>; // 约定叫声明（key 即 convention id）
  namedConstraints?: Record<string, Constraint>; // 供 requires/shows/denies 里 { kind:"ref" } 引用
  trees: SysTree[];                // 规则森林的根
  sharedTrees?: Record<string, SysTemplate>; // 共享子树（按需 DAG）
}

export interface SysTree { id: string; title?: string; description?: string; states: SysState[] }

export interface SysState {
  id: string;                      // 体系内唯一
  pattern: string;                 // 见 §3
  description?: string;
  coverage?: "exhaustive" | "partial"; // 默认 partial；L08 用来决定 gap 的严重级
  rules: SysRule[];
}

export interface SysRule {
  id: string;                      // 体系内唯一
  priority: number;                // 整数，大者优先
  when?: CallFacts;                // 叫牌事实（硬门槛，不参与软分）
  requires?: Constraint;           // 手牌约束（可软拟合）
  call: Call;                      // 本规则叫出的叫品
  shows?: Constraint;              // 正向显示；缺省 = 无
  denies?: DenySpec[];             // 显式否认
  alert?: boolean | { required?: boolean; text?: string }; // 归一化为 { required, text? }
  establishes?: EstablishSpec;
  convention?: string;             // 约定叫 id：启用时才可用 + 必须 alert
  explain?: string;                // 理由模板（可含 {shows} 之类占位）
  derivedDenies?: "strong" | "soft" | "off"; // 默认 strong（L05 §4.4）
  children?: ChildRef[];           // 后继子树引用（结构/可达性/编辑器展示用）
}

export type DenySpec =
  | Constraint
  | { text: string; constraint?: Constraint; strength?: "strong" | "soft" };

export interface EstablishSpec {
  forcing?: "none" | "one_round" | "game";
  gameForce?: boolean;
  agreedSuit?: Suit | "bid";       // "bid" = 本叫品花色（叫 NT 时非法）
  asking?: string;                 // 发起问叫（约定叫 id）
  answers?: string;                // 回答哪个问叫（约定叫 id）
}

export type ChildRef = string;     // 同体系 SysState.id，或 "@<sharedTree 名>"
```

`SysTemplate` 的 state 与 `SysState` 同形；`SysTemplate = { title?: string; states: SysState[] }`。

**归一化**（`normalizeSystemDoc`）：`alert: true → { required: true }`、`alert: false/缺省 → null`；`denies` 的元素若为 `Constraint` 归一化为 `{ constraint }`（`text` 由 `describe` 生成）；`coverage` 缺省 `partial`；`priority` 缺省为 `0` 仅在导入时允许（校验 warn `DEFAULT_PRIORITY`）。归一化后的对象才是存储与运行时形态。

## 3. 情境模式 `pattern`

**语义**：一个 state 的 pattern 描述「叫牌进行到此处、**当前轮到我方叫牌**（`?`）」的局面。匹配对象是**剥离前导 Pass 后**的叫牌序列（`matchKey`），不含绝对座位（体系与方位无关）。

```
pattern := token ( "-" token )*        // 分隔符 "-" 与空白等价
token   := "?"                         // 必须在最后一个；表示“下一个应叫者即本情境”
         | "..."                       // 仅可出现在开头：任意前缀（不锚定）
         | "*"                         // 任意一个叫品
         | call                        // 1C..7NT / P / X / XX
         | "(" alt ("|" alt)* ")"      // 完整叫品二选多，如 (1H|1S)
         | "1".."7" "(" denom ("|" denom)* ")"   // 同阶花色缩写，如 1(H|S)、1(NT|S)
         | ("bid<" | "bid<=" | "bid>" | "bid>=") call  // 量词：仅可单独作为最后一个 token（在 ? 之前）
         | "(" token ")"               // 括号注释：忽略匹配；仅当 pattern 无前导 ... 时校验“该叫品来自对方”
```

展开：alternation 在编译期按笛卡尔积展开为多条具体 pattern（上限 64 条，超限报 `PATTERN_TOO_COMPLEX`）。编译产物：

```ts
export interface CompiledPattern {
  source: string;
  tokens: CompiledToken[];   // 展开后的具体 token 序列（不含 ?）
  anchored: boolean;         // 无前导 ...
  quantifier?: { op: "<" | "<=" | ">" | ">="; bid: Call }; // 若以量词匹配
  literalCount: number;      // 非通配 token 数（特异性用）
  minLength: number;         // 匹配所需最少叫品数
}
export interface CompiledToken { kind: "call" | "any"; call?: Call; literal: boolean }

export function compilePattern(pattern: string): CompiledPattern | null; // 非法返回 null（由校验报错）
export function matchPattern(cp: CompiledPattern, matchKey: readonly Call[]): boolean;
```

**匹配规则**
- 所有 token 必须连续对齐：`anchored=true` 时 `matchKey` 长度恰好等于 `tokens.length`（或量词情形下 ≥ min? 量词单独 token：`bid<2H - ?` 表示匹配任意叫牌历史，只要**最后一个非 Pass 叫品**的 `bidRank < bidRank(2H)`；`tokens` 为空 + quantifier）。`anchored=false`（`...` 开头）时 `matchKey` 以 `tokens` 结尾（`*` 逐位对齐）。
- 量词语义基于**最后一个叫品**（非 P/X/XX 之外的最后应叫者叫品？确认为“当前最高定约叫品”，即 `auctionState.lastBid`）：`bid<2H` ⇔ `lastBid` 存在且 `bidRank(lastBid) < bidRank("2H")`；`bid>=2C` 同理。P/X/XX 都不会成为 `lastBid`，所以“对方开叫 1S 我 pass 后下一家仍满足 bid>=1S”是自然结果。
- 括号注释校验：仅在 `anchored=true` 且全部 token 为具体叫品时，按 `matchKey` 长度 + `?` 位置可推出每个叫品的出牌座位（相对 `?` 逆推）；若注释与“对方/我方”不符 → 校验错误 `PATTERN_SIDE_MISMATCH`。这保证 02 示例里 `1D - P - 1S - (2C)` 的注释不会写反。

**特异性（选情境用）**

```
specificity = (anchored ? 1000 : 0) + literalCount * 10 + tokens.length
```

- 先比 `anchored`，再比字面 token 数（展开自 alternation 的 token `literal=false`），再比总 token 数（通配越少越具体）。
- 同分（同 specificity）且有多个 state 匹配当前 `matchKey` → 运行期抛 `AmbiguousContextError { stateIds, auction }`，加载期能查出的（编译后完全相同 pattern）直接报 `DUPLICATE_COMPILED_PATTERN`。
- 典型效果：`1NT - ?`（anchored，2 literal）> `... - 1NT - ?`；`1H - ?`（literal 2）> `1(H|S) - ?`（literal 1）；`1NT - P - ?`（3 literal）> `1NT - * - ?`（2 literal）。

**`stateKey` 与 `matchKey`**

- `matchKey(auction)`：`auction` 去掉前导 `P` 后的序列（用于匹配 pattern；`1NT - ?` 对 `P - P - 1NT` 同样成立，此时“我是否已 pass”由 `when.passed_hand` 区分）。
- `stateKeyOf(auction, dealer, opts?)`：**保留前导 Pass、带绝对座位**的规范化字符串，含局况与配置摘要：
  ```
  `${dealer}|${vul ?? "-"}|${configDigest ?? "-"}|${calls.map((c,i)=>`${nextSeat(dealer,i)}:${c}`).join(" ")}`
  ```
  用途：缓存、重放、定位、分析节点键（`nodeKey = stateId + "@" + stateKey` 的简称由调用方决定）。`P - P - 1NT` 与 `1NT` 的 `stateKey` 不同（它们是不同的叫牌史），但匹配同一个 state。

## 4. 规则与叫牌事实

### 4.1 `CallFacts`（`when`）：只描述叫牌事实，不是手牌

```ts
export type Role = "opener" | "responder" | "overcaller" | "advancer" | "rebidder";

export interface CallFacts {
  // 角色（相对当前叫牌者 hero）
  my_role?: Role | Role[];
  partner_role?: Role | Role[];

  // 叫牌史事实
  passed_hand?: boolean;         // hero 此前 Pass 过
  partner_passed?: boolean;      // partner 此前 Pass 过
  partner_bid?: boolean;         // partner 叫过非 Pass 叫品
  opponent_bid?: boolean;        // 任一对手叫过非 Pass 叫品
  my_calls?: number;             // hero 此前非 Pass 叫品数
  partner_last_call?: Call;      // partner 最近一次非 Pass 叫品
  partner_suit?: Suit | "none";  // partner 最近一次花色叫品（不含 NT）的花色；无则 "none"
  last_call?: Call;              // 紧邻的上一叫品（含 Pass/X/XX）
  last_call_by?: "partner" | "opponent";
  last_call_is_pass?: boolean;
  last_call_is_double?: boolean;
  rho_last_call?: Call;          // 右手方（上家）最近一次叫品
  lho_last_call?: Call;          // 左手方（下家）最近一次叫品
  unbid_suits?: Suit[];          // 至今无人叫过的花色（不含 hero 将要叫的）

  // 我方状态（来自 ConstraintContext 的 establishes）
  forcing_active?: boolean;      // 我方处于 one_round/game 逼叫中
  game_force_active?: boolean;
  asking_pending?: boolean;      // 有待答问叫
  agreed_suit?: Suit | "none";   // 已约定的将牌

  // 约定叫与配置
  convention_enabled?: string | string[];  // 单个或全部启用
  convention_disabled?: string | string[];
  config?: Record<string, ConfigValue>;    // 与生效 config 严格相等

  // 组合
  all?: CallFacts[];
  any?: CallFacts[];
  not?: CallFacts;
}

export interface FactContext {
  auction: readonly Call[];
  dealer: Seat;
  seat: Seat;                    // hero
  system: LoadedSystem;
  // 来自引擎的知识状态（L05）；缺省视为空
  sideState?: { forcing?: "none" | "one_round" | "game"; gameForce?: boolean; askingPending?: boolean; agreedSuit?: Suit | null };
}
export function computeCallFacts(ctx: FactContext): CallFacts;
export function evaluateWhen(when: CallFacts | undefined, facts: CallFacts): { ok: boolean; reason?: string };
```

**角色推导**（`my_role`，由 `dealer + auction` 推出，规则如下，测试逐条锁定）：

1. 双方尚无人叫过（`auction` 全 Pass 或为空）→ `opener`。
2. hero 已叫过非 Pass 叫品 → `rebidder`。
3. 本侧（hero 与 partner）只有 partner 叫过：
   - 对手从未叫过 → `responder`；
   - 对手先叫（partner 是争叫）→ `advancer`；
   - 对手也叫过但 partner 是本侧首次叫牌（partner 先开叫、对手再争叫）→ 仍 `responder`。
4. 仅对手叫过、本侧未叫 → `overcaller`。
5. partner_role 用同样规则以 partner 为 hero 视角（只用于需要“搭档是开叫人/争叫人”的规则，如 `my_role: "advancer"` 可替代）。

**`evaluateWhen` 语义**
- 所有出现字段按 **AND** 组合；`undefined` 字段不约束。
- `my_role: "x"` 或数组均表示“∈”；`partner_*` 同理。
- `last_call_by` 由“紧邻上一叫品是谁叫的”判定；`rho_last_call/lho_last_call` 取该方位最近一个叫品（含 P）。
- `unbid_suits` 每次按当前叫牌史重新计算（O(4)）。
- `all/any/not` 递归；`not: { x }` 只在其余字段 AND 之后对 `x` 取反（`not` 内部独立求值）。
- 失败时 `reason` 给出人类可读首因（如「约定叫 stayman 未启用」「不是争叫位置（my_role=responder）」），供 L05 写入 `CandidateTrace.exclusion.reason`。
- **`when` 不参与软拟合**（L05 §4.2）。

### 4.2 `requires` / `shows` / `denies` / `alert` / `establishes`

- `requires`：`Constraint`（L02），作用域 self；`validateConstraint` 在加载期跑。缺省 = 恒真（该规则只看 `when`）。
- `shows`：`Constraint`，描述本叫品向搭档正向显示的内容；由引擎写入 `ConstraintContext`（L05 §4.4），可被 `describe` 展示。
- `denies`：显式否认列表。`{ constraint }` 参与推理与可满足分析；只有 `{ text }` 的条目只做展示（不参与推理，加载校验不报错）。
- `alert`：归一化为 `{ required: boolean; text?: string }`。约束：**带 `convention` 的规则必须 `required=true` 且 `text` 非空**（`MISSING_ALERT` 错误）；`required=true` 但缺 `text` → warn。自然叫不标 Alert。
- `establishes`：进入 `EstablishState` 的增量（L05 §2.2 / §4.5）。`agreedSuit: "bid"` 在 `call` 为 `NT` 时校验报错 `AGREED_SUIT_ON_NT`；`asking` 若为约定叫 id 必须在 `conventions` 中声明（`UNKNOWN_CONVENTION`）。
- `explain`：模板字符串，支持占位 `{shows}`、`{denies}`、`{call}`、`{partner_suit}` 等（占位由 L05 用 `describe` 或事实填充）；缺省 → 引擎用 `shows/denies` 自动拼（warn `MISSING_EXPLAIN` 不阻塞）。
- `convention`：声明该规则属于哪个约定叫。**启用条件自动生效**（无需再写 `when.convention_enabled`）：`isConventionEnabled(id)` 为假时规则在引擎侧以 `stage="when"`、`reason="约定叫未启用"` 排除。
- `children`：结构引用（`SysState.id` 或 `"@templateName"`）。加载校验：引用的 state 存在；内联子 state 的 pattern 固定前缀必须是父 state 的 tokens + 本规则 `call` 的前缀（否则 warn `CHILD_PATTERN_MISMATCH`，提示可能写错）；`@template` 必须存在；循环引用模板报 `TEMPLATE_CYCLE`（展开只复制 state，不复制其 children 的展开树，因此循环只在 `@A → @B → @A` 引用上定义）。

**同一叫品多规则（anyOf）**：同 state 内多个规则 `call` 相同且都硬命中时，由 L05 合并 shows/alert/explain（首条 ruleId 为主）。

## 5. 共享子树与组合

- **共享子树（`sharedTrees`）** 是一组可用自身完整 pattern 书写的 `SysState`；任何树或规则的 `children: ["@name"]`、或 `trees` 中通过 `children` 引用，表示“把该模板的 state 纳入体系可用状态集”。多个引用点共享同一份定义（按需 DAG）。
- **不要求前缀拼接**：模板 state 的 pattern 写完整的叫牌上下文（可用 alternation 覆盖多锚点，如 `1(H|S) - ?`），运行时所有 state 都按 pattern 全局匹配。
- **角色参数如何绑定**：所有 `when` 事实都是**相对 hero** 的（`my_role` / `partner_*` / `last_call_by` / 方位相对），`computeCallFacts` 在匹配时按实际座位算出，因此模板不需要、也不允许把 `opener/responder` 绑成绝对座位。模板的“角色要求”表达为规则里的 `when.my_role`（如 `@nt_stayman_reply` 的规则写 `when: { my_role: "opener" }` 表示答叫方是开叫 1NT 的人）。
- **展开**：`loadSystem` 为每个模板 state 生成 `LoadedState { id: "@name/stateId", source: "@name" }`，只在至少被一个 `children`/树引用时纳入；内联 state 的 `id` 保持在体系内唯一。编辑器树视图用 `children` 关系展示，运行时用 `pattern` 匹配——两者由校验保证一致（`CHILD_PATTERN_MISMATCH`）。
- **状态数上限**：`states ≤ 2000`、`rules ≤ 10000`、alternation 展开总条数 ≤ 2000，超限报 `SYSTEM_TOO_LARGE`（防止病态输入）。

## 6. 加载 `loadSystem` 与 `resolveContext`

```ts
export interface SystemOverrides {
  config?: Partial<Record<string, ConfigValue>>;
  conventions?: Record<string, boolean>;   // 本局覆盖：true/false
}
export interface LoadedSystem {
  doc: SystemDoc;                     // 归一化后的 doc
  version: number;
  config: Record<string, ConfigValue>;// 生效 config（默认被 overrides 覆盖）
  conventions: Record<string, ConventionDef>; // 生效开关写入 enabled
  configDigest: string;               // FNV-1a 十六进制摘要（config + conventions 生效值），进 stateKey/缓存键
  states: readonly LoadedState[];
  rulesById: ReadonlyMap<string, { rule: SysRule; state: LoadedState }>;
  isConventionEnabled(id: string): boolean;
  resolveContext(auction: readonly Call[], dealer: Seat, seat: Seat): ResolvedContext;
}
export interface LoadedState { id: string; treeId: string; state: SysState; compiled: CompiledPattern[]; template?: string }
export interface ResolvedContext {
  state: LoadedState;
  /** 匹配到的高特异度 state（若多于 1 个同分解，resolveContext 抛 AmbiguousContextError） */
  alternatives: LoadedState[];
  stateKey: StateKey;
  facts: CallFacts;
}

export function loadSystem(doc: SystemDoc, opts?: { overrides?: SystemOverrides }): LoadedSystem;
  // 1) zod 解析 + normalize   2) collect states（trees + referenced templates）
  // 3) compile patterns         4) 建 rulesById / 索引（按最后一个字面叫品分桶）
  // 5) 跑 validateSystem（errors>0 → SystemLoadError{ issues }）
export function resolveContext(loaded: LoadedSystem, auction: readonly Call[], dealer: Seat, seat: Seat): ResolvedContext | null;
  // 无匹配返回 null（引擎走 fallback / undiscussed，L05 §5/§6）
export function stateKeyOf(auction: readonly Call[], dealer: Seat, opts?: { vulnerability?: Vulnerability; configDigest?: string }): StateKey;
export class SystemLoadError extends Error { issues: Issue[] }
export class AmbiguousContextError extends Error { stateIds: string[]; auction: Call[] }
export class NoContextError extends Error { auction: Call[]; dealer: Seat; seat: Seat }
```

**`resolveContext` 步骤**
1. 校验 hero 是下一个应叫者（用 `auctionState`，否则抛 `IllegalTurnError` 透传）。
2. `matchKey = stripLeadingPasses(auction)`；`facts` 可用惰性计算（只在需要时算 `computeCallFacts`——先匹配 pattern；无候选直接返回 `null`）。
3. 取索引桶（按 pattern 最后一个字面 token 的 `call`；无则通配桶）候选 state，逐个 `matchPattern`。
4. 有匹配：按 specificity 降序；最高分唯一 → 返回；多个同分 → `AmbiguousContextError`（这是体系缺陷，加载校验已能查相同编译 pattern，但不同 pattern 文本可编译为同一匹配行为的情况由运行时兜底）。
5. 无匹配 → `null`（不抛 `NoContextError`；`NoContextError` 只用于 `assertContext` 这类调用方辅助）。

**`resolveContext` 与配置**：pattern 里没有配置；配置只通过 `when.config` 与约定叫开关影响规则候选（L05 负责把被排除的规则写进 `CandidateTrace`）。

## 7. 静态校验 `validateSystem`

```ts
export interface Issue {
  code: string; severity: "error" | "warn"; path: string;   // 如 "trees[0].states[2].rules[1].alert"
  message: string; stateId?: string; ruleId?: string;
}
export interface ValidationReport { ok: boolean; errors: Issue[]; warnings: Issue[]; stats: { states: number; rules: number; conventions: number; templates: number } }
export function validateSystem(doc: SystemDoc): ValidationReport;
```

**错误码表**（`error` 阻塞保存/加载；`warn` 提示）

| code | 级 | 触发 |
| --- | --- | --- |
| `SCHEMA_INVALID` | E | zod 路径级错误（类型、未知字段策略：未知字段 warn） |
| `INVALID_CALL` | E | `call` 不是合法叫品 |
| `DUPLICATE_STATE_ID` / `DUPLICATE_RULE_ID` | E | 体系内重复（state 含模板展开后；rule 全局唯一，便于 `ruleId` 定位） |
| `INVALID_PATTERN` / `PATTERN_NOT_TERMINATED` / `PATTERN_TOO_COMPLEX` | E | 模式语法错误 / 未以 `?` 结束 / alternation 展开超 64 |
| `PATTERN_SIDE_MISMATCH` | E | 括号注释与逆推的“对方/我方”不符 |
| `INVALID_PRIORITY` | E | 非整数或 `abs > 1e6` |
| `DANGLING_CHILD` / `UNKNOWN_TEMPLATE` / `TEMPLATE_CYCLE` | E | children 指向不存在的 state/template、模板循环引用 |
| `CHILD_PATTERN_MISMATCH` | W | 内联子 state 的 pattern 未以“父 pattern + rule.call”开头 |
| `DUPLICATE_COMPILED_PATTERN` | E | 两个 state 编译后匹配行为相同（同 anchored/同 tokens） |
| `INVALID_CONSTRAINT` | E | `requires/shows/denies` 内 `validateConstraint` 失败或 ref 未定义 |
| `UNKNOWN_CONVENTION` | E | `convention` / `establishes.asking/answers` 引用了未声明的约定叫 |
| `UNKNOWN_CONFIG_KEY` | W | `when.config` 引用了 `config` 未定义的 key |
| `MISSING_ALERT` | E | 带 `convention` 的规则 `alert.required !== true` 或缺 `text` |
| `MISSING_EXPLAIN` | W | 规则无 `explain`（引擎会自动拼，不阻塞） |
| `EMPTY_STATE` | W | state 无 rules |
| `UNREACHABLE_STATE` | W | state 既不属于任何树根链路也无法从根/模板引用到达（`children` 图） |
| `CONFLICTING_RULES` | E | 同 state 同 `priority`、`when/requires` 结构相同（规范化 JSON 相等）但 `call` 不同（静态可判的冲突；其余交 L08） |
| `AGREED_SUIT_ON_NT` | E | `establishes.agreedSuit:"bid"` 但 `call` 为 NT |
| `SYSTEM_TOO_LARGE` | E | 超出 §5 的规模上限 |
| `DEFAULT_PRIORITY` | W | 规则缺 `priority`（导入时补 0） |

**结构校验 vs 智能分析的边界**：`validateSystem` 只做不依赖求解器的结构/语义检查（快，编辑器每次按键可跑）；「同节点两条规则可能同时命中」「规则集在某节点有覆盖缺口」「路径不可达」由 `bridge-analysis`（L08，采样 + Z3）给反例手牌。`CONFLICTING_RULES` 只是其中静态显然的那一类。

## 8. 序列化、YAML 与预置体系

```ts
export function exportJson(doc: SystemDoc): string;              // 2 空格缩进、键顺序稳定
export function importJson(text: string): SystemDoc;             // zod + normalize，失败抛 SystemFormatError
export function exportYaml(doc: SystemDoc): string;              // 键顺序稳定
export function importYaml(text: string): SystemDoc;             // 支持文档完整形态，及单树简写 `states: [...]` → trees:[{id:"main"}]
export function normalizeSystemDoc(input: unknown): SystemDoc;
export class SystemFormatError extends Error { issues: Issue[] }
```

- **运行时/存储格式 = JSON 版 `SystemDoc`**（`bidding_systems.definition_json` / `bidding_system_versions.definition_json`）。YAML 仅用于导入导出、代码仓库里的人工审阅稿、编辑器“高级视图”。
- YAML 读写用 `yaml` 包（`parseDocument` 保留顺序/注释不做保证）；**往返性质**：`importYaml(exportYaml(doc))` 深等于 `normalize(doc)`（测试锁定；不承诺保留注释）。
- 预置体系以 **JSON 模块**随包分发（`packages/bridge-system/systems/two-over-one-gf.json`、`simple-precision.json`），导出 `BUILTIN_SYSTEMS: readonly SystemDoc[]`；浏览器直接 import 打包，不走 fs。预置体系必须通过 `validateSystem`（包内单测）与黄金集（`bridge-bench`）。
- 站点层种子：迁移/启动时把 `BUILTIN_SYSTEMS` 幂等写入 `bidding_systems`（`is_builtin=1`、`owner_user_id=NULL`）及 `bidding_system_versions`（P01）；管理员在后台编辑预置体系 = 写入新版本（L04 不改名，仍以 slug 定位）。

## 9. 配置与约定叫开关

```ts
export function resolveOverrides(doc: SystemDoc, overrides?: SystemOverrides): { config: Record<string, ConfigValue>; conventions: Record<string, ConventionDef> };
export function patchSystemOverrides(overrides: SystemOverrides | undefined, patch: SystemOverrides): SystemOverrides; // 合并（本局覆盖）
export function configDigest(config: Record<string, ConfigValue>, conventions: Record<string, ConventionDef>): string;
```

- 生效顺序：`doc.config`（默认）→ `overrides.config`（本局覆盖，值必须同类型，否则抛 `INVALID_OVERRIDE`）；约定叫：`doc.conventions[id].enabled` → `overrides.conventions[id]`。`overrides` 引用未声明的 config key / convention id → `INVALID_OVERRIDE`（不静默忽略）。
- `configDigest` 覆盖：config 键排序后 JSON + 每个 convention 的 `enabled`；FNV-1a 32 位输出 8 位 hex。**改一个开关就改 digest**，缓存与 stateKey 不串。
- 会话记录保存 `overrides`（`ns_overrides_json` / `ew_overrides_json`，P01），回放时重新 `loadSystem(snapshotDoc, { overrides })` 必得同一 `configDigest`（测试）。

## 10. 与引擎 / 分析的契约

- 引擎：`resolveContext` 得 `state` + `facts`；对 `state.rules` 用 `evaluateWhen(rule.when, facts)`、约定叫启用检查（`rule.convention ? isConventionEnabled : true`）、`evaluate/scoreSoft(rule.requires)`；`shows/denies/establishes/alert/explain` 由引擎消费（L05）。
- 分析（L08）：读取 `LoadedSystem.states`，用 `NodeDomain`（父路径 + state 规则）编码约束；`coverage` 字段决定 gap 是否阻塞。
- 站点编辑器：`validateSystem` 做实时校验；保存前 errors 必须为 0（warnings 可存并展示）；`loadSystem` 失败视为服务器端拒绝保存的兜底。

## 11. 测试清单（`../04-testing.md` §1 A/B/I）

| 类别 | 内容 |
| --- | --- |
| pattern 编译/匹配 | 每个语法 token；alternation 展开与上限；`...` 前缀匹配；量词 `< <= > >=`；括号注释正反例；`PATTERN_NOT_TERMINATED` / `SIDE_MISMATCH` |
| 特异性 | `1NT - ?` vs `... - 1NT - ?`；`1H - ?` vs `1(H|S) - ?`；`1NT - P - ?` vs `1NT - * - ?`；同分运行时 `AmbiguousContextError` |
| pattern×Pass | `P - P - 1NT` 匹配 `1NT - ?` 且 `passed_hand=true`；`1NT - P - ?` 不匹配 `1NT - ?`；前导 Pass 剥离不丢“已 pass”事实 |
| CallFacts | 5 类 role 推导逐条（开叫/应叫/争叫/应叫者回应/再叫，含对手先叫与先开叫后争叫两种）；`partner_passed`/`partner_suit`/`unbid_suits`/`last_call_by`；`config` 严格匹配；`convention_enabled/disabled`；`all/any/not`；失败 reason 文案快照 |
| 校验 | 每个 error/warn code 至少一个触发用例 + 合法体系 0 error；`MISSING_ALERT` 对 convention 规则；`CONFLICTING_RULES`；`DUPLICATE_COMPILED_PATTERN`；规模上限 |
| 加载/解析 | `loadSystem` 展开 sharedTrees（DAG 引用同一模板只展开一次）、`configDigest` 随覆盖变化、`resolveContext` 无匹配返回 null、`SYSTEM_LOAD_ERROR` 带 issues；`SystemLoadError` 不可被吞 |
| 序列化 | JSON 往返深等；YAML 往返深等；`importYaml` 单树简写；`exportYaml` 稳定快照；非法输入 `SystemFormatError` |
| 预置体系 | `BUILTIN_SYSTEMS` 全部 `validateSystem().ok`；`loadSystem` 成功；2/1GF 至少含开叫/应叫/再叫/竞争/满贯的冒烟 state 快照（与黄金集联动） |
| 覆盖/交叉 | 对预置体系随机生成 500 条合法叫牌序列，`resolveContext` 永不抛 `AmbiguousContextError`（除已知缺陷用例）；每个 state 至少有 1 个可匹配样例（配合 L08 覆盖报告） |

## 12. 未决与假设

- **`pattern` 是否需要“我方/对方”标记参与匹配**：当前定为注释性质（匹配只按叫品值 + `when` 的事实区分），由 `PATTERN_SIDE_MISMATCH` 校验防写反。若实际 2/1GF 规则里出现“同一叫牌序列、同一 `when` 事实但不同角色语义”的冲突，再评估把括号升级为匹配条件（会改 `matchKey` 结构与缓存键，尽量现在定死）。
- **`coverage: exhaustive` 的判定**：阶段 1 预置体系先按节点标注（开叫节点穷尽；复杂竞争节点 partial），等 L08 跑出报告后逐节点确认。
- **YAML 里的简写**（`states:` 顶层、模板 `params:`）只有 `params` 不接受（会被当作未知字段 warn 并忽略）；若真实规则需要参数，按 §5 用 `when.my_role` 表达。
- 预置体系的 `id/slug`：`two-over-one-gf`、`simple-precision`（与站点 `/systems/[slug]` 一致，P02）。
- `stateKey` 内含 `configDigest` 造成的缓存键数量增长可接受（每局一套覆盖）；缓存按 `(stateKey, rules 快照)` 的失效由会话内快照保证。
