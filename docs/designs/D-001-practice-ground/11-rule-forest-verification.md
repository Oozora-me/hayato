---
id: PD-001-11
title: D-001 · 11 规则森林的形式化验证手段（维护体系的安全网）
status: draft
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 11 规则森林的形式化验证手段

> 问题：体系改一条规则/加一个状态，怎么知道没改坏？抽样对拍和黄金集只能事后发现一部分；需要**分层的形式化手段**。
> 结论：能做，而且规则森林的数据结构恰好适合“静态规则 + SMT（Z3）+ 有限自动机 + 运行时不变量”的组合；纯形式化证明不了“桥牌打得对”，它证明的是**内部自洽、覆盖、合法、无歧义、契约不变量**，桥牌语义正确性仍靠黄金集/语料/专家审阅。
> 本文补充 `03-detailed/L08-analysis.md`（Z3 编码与 conflict/gap/unreachable 三类判定），并给出**维护期**要新增的判定、落点与顺序。

## 0. 结论先行（按性价比排序）

| 优先级 | 手段 | 能回答的问题 | 成本 | 落点 |
| --- | --- | --- | --- | --- |
| 1 | **静态合法性/结构检查**（无 Z3） | 规则叫品是否必然非法？action 是否可解析？状态 pattern 是否歧义？约定关闭有无替代？ | 极低（毫秒） | Step 0 / M1，每次保存与 CI |
| 2 | **规则级 SMT（Z3，单状态单座位一手牌）** | 两条规则会同时命中吗（冲突）？规则永远死掉吗？是否存在无规则可命中的手牌（gap 反例）？约束可满足吗？ | 低（每查询 ms 级；52 个布尔 × 1 座位） | M1 提前接入（L08 的子集） |
| 3 | **状态级有限分析（分支/座位场景枚举 + pattern 自动机）** | 多分支（如同伴 2C/2H/2S）是否都有规则覆盖/守卫？状态永不命中/被更具体状态遮蔽？状态守卫 `when` 是否可满足？ | 中 | M1–M2（与 state v2 同批） |
| 4 | **单元格穷举（symbolic cell enumeration）** | 每个状态里所有规则真假组合下，引擎输出是否合法、确定、符合优先级？ | 中（用 Z3 模型作代表手牌，组合数有限） | M2 |
| 5 | **运行时约束 + 属性 fuzz** | 任何路径都不产生非法叫品 / 冲突 / 知识归属错乱？ | 低 | Step 0 起持续 |
| 6 | **有界模型检查（关键时序不变量）** | GF 建立后不会被 Pass 出局、强制叫品不被 pass、已知不变量 | 高 | M4（先做运行时+fuzz 覆盖） |
| 7 | **回归门禁（非形式化但必须）** | 这次改动有没有把“本来对的桥牌判断”改坏？ | 中 | 黄金集 + BB 语料 + 快照 + 突变测试 |

**不要指望**：形式化能证明“2/1GF 的点力边界是桥牌正确”的——那需要规则清单/教材/专家/实战语料（D31/D34）。形式化负责“不崩、不冲突、不非法、不漏、可维护”；回归负责“桥牌语义不退化”。

## 1. 判定对象与前提

规则森林的运行语义（`bridge-system` + `bridge-engine`）：

- 状态选择：`pattern`（anchored 精确 / `...` 后缀）+ `state.when`（叫牌事实）+ `state.priority` → 唯一状态（并列报错）。
- 规则裁决：`when`（叫牌事实，与手牌无关）→ 约定开关 → `requires`（该行牌方 13 张手牌约束）→ 同优先级冲突报错 → 高优先级胜出。
- 输出：`call` 或 `action`（由上下文解析成具体叫品）。

**关键结构化事实（决定可判定性）**：
1. 规则级判定只涉及**一个座位的一手牌**（52 个布尔）+ 有限离散的叫牌事实（dealer∈4、seat∈4、叫牌序列决定），所以是**有限域可判定**，Z3 很便宜。
2. 状态 pattern 是有限 token 语言（35 个叫品 + 通配/通配量词），与叫牌事实、合法性（bid 单调递增、三 Pass 结束）可构成有限自动机/有界抽象。
3. 跨整副牌/多轮策略的性质（时序不变量）不是单查询问题，需要有界展开或运行时保证。

## 2. 各层手段与具体判定

### L0 静态检查（确定性、无 SMT；每次保存/加载/CI 必跑）

| 判定 | 做法 | 目前状态 | 能抓的实际 bug |
| --- | --- | --- | --- |
| 规则静态叫品合法 | 对每个状态的每个 pattern 分支，取分支前缀最高叫品 `h`；若规则是静态 bid 且 `bidRank(call) ≤ bidRank(h)`（且无更高优先级遮蔽说明）→ error | **未实现**；审阅实测 6 条（`comp_1nt_2d/2h/2s`） | P0-1 |
| action 可解析 | 解析 `action` 的花色/阶数域：对分支所有可能最高叫品枚举（有限），确认目标存在且存在合法叫品；无解 → error；`children` + action → error | 未实现（08 §3.3 设计） | 未来 action 规则 |
| 状态 pattern 歧义 | 编译后：同最高特异性（anchored/literal/token 数相同）+ 同 priority 的两个状态 → error（不看守卫） | 部分（`DUPLICATE_COMPILED_PATTERN` 只查完全相同） | M2 通用状态后必然出现 |
| 约定关闭替代 | 对每个状态，枚举引用到的约定开关（该状态涉及的约定 k 通常 ≤3，2^k）；关闭任一个后，原约定规则提供的每个可解析叫品仍须有非约定替代（或 `fallback:'none'` 声明） | 未实现 | 57 条无替代 |
| 规则字段/约束结构 | `validateSystem` 现有：约束校验、Alert、dangling children、重复 id、循环、未声明约定 | 已实现（errors 0 / warnings 18） | 结构问题 |
| 守卫键合法 | `when`/`state.when` 只允许 facts 白名单键；`partner_last_call` 等值合法叫品 | 未实现 | 拼写错误静默失效 |

### L1 规则级 SMT（Z3；L08 §5 编码的落地子集）

编码（与 L08 一致）：`hold[seat][card] : Bool`，每张牌恰好属一个座位、每座位 13 张；`hcp/len/shape/holds/eval(SMT)/ref` 直接 inline 为公式；事实 `when` 在**每个座位场景**下是常量（见 L2 场景枚举），不进入公式变量。

| 查询 | 公式 | 含义/输出 | 现有体系上的预期命中 |
| --- | --- | --- | --- |
| `SAT(requires)` | `D(state) ∧ requires_r`（可加 shows） | UNSAT → 规则永不命中（`UNSAT_RULE`），给 unsat core 指出矛盾约束 | 待跑；能抓手写区间写反/矛盾形状 |
| `conflict` | 同状态、同 priority、不同叫品：`requires_p ∧ requires_q` SAT？ | SAT → 两条会同时命中 → 运行时 `SystemConflictError`；模型解码为反例手牌（必须用 `bridge-constraints.evaluate` 回声校验） | `resp_2d/2h/2s` 新花 3×3 对（5-5 反例手牌） |
| `dead/shadowed` | `requires_r ∧ ∧_{s∈H(r)} ¬requires_s`，H(r)=同状态中 when 兼容、priority 更高、命中时必然压过 r 的规则；UNSAT → r 永远赢不了（`SHADOWED_RULE`）；若 H 与 r 同叫品则提示冗余 | 规则级死规则检测；比 L08 的 gap 更细 | 可查 `rebid_1d_2x` 被 `r_bal_*` 遮蔽的规则 |
| `gap`（反例手牌） | 对 `coverage='exhaustive'` 的状态：`D(state) ∧ ¬(∨ requires_i)`（只取可编码规则；有不可编码规则则 `inconclusive`） | SAT → 给出一手没有任何规则命中的手牌（`GAP`） | 开叫/应叫/竞争各状态未覆盖手牌；直接生成补规则工作单 |
| `subsumption` | `requires_r ⇒ requires_s`（`¬requires_r ∨ requires_s` UNSAT）且 s 优先级更高：r 被完全覆盖；同叫品可合并 | 维护期发现“写了但永远用不到/重复” | — |

**维护期价值**：这三类查询让“改规则”从“跑黄金集碰运气”变成“证明性质仍成立”。改成冲突/矛盾/死规则会**在保存前被拦**并给出反例手牌。

**限制与诚实标注**：自定义/未提供 SMT 编码的 evaluator → 相关查询标 `inconclusive`（L08 §6）；`gap` 对 `coverage='partial'` 状态只报 info；`D(state)` 单状态局部时默认“任意合法手牌”，若状态有前置进局约束需用路径约束（L08 的 `D(node)`）避免误报。

### L2 状态级分析（座位场景枚举 + pattern 自动机/有界抽象）

**2.1 分支覆盖枚举（多分支守卫检查；纠正早期“敌我不分”的误判）**
先澄清一个事实：anchored pattern 的 token 相对当前行牌方座位是固定的（第 j 个 token 的座位 = actor − L + j，L=token 数），所以 `1D - P - (2C|2H|2S) - P - ?` 的第 3 个叫品永远是同伴的 2/1 应叫（无论谁发牌、前导 Pass 多少）。它在 deal 270 里出错的真实原因是：**状态把同伴的 2C/2H/2S 三个分支合并在一个规则集里，而规则没有按 `partner_last_call` 守卫**——`r_rebid_1d_2x_2d` 在同伴 2H 后也叫 2D（低于 2H，非法）。同类还有 `weak2_cont_*_newsuit` 的 3D/3H 续叫。

由此得出更准确、也更便宜的静态检查（已部分落地：L0 `RULE_CALL_ILLEGAL` 已能抓其中非法者）：
- 对每个多分支状态的每个**分支**（pattern 交替 token 逐个取值；`partner_last_call` 是该分支上的常量）逐条检查规则：
  - 分支 × 规则组合下，若规则 `when` 在分支上必然不成立 → 标 `RULE_BRANCH_MISMATCH`（规则只在别的分支有效）；
  - 分支 × 规则组合下，若规则可命中但静态叫品非法 → 已被 L0 抓住（`RULE_CALL_ILLEGAL`）；
  - 某分支没有任何规则可命中 → `STATE_BRANCH_GAP`（给工作单，不算 error 除非 `coverage=exhaustive`）。
- 另需枚举 `(dealer, seat, 前导 Pass 数 mod 4)` 场景（16 种 + pass 奇偶），因为 `facts` 里的 `passed_hand/my_role/opener` 等会随谁先 Pass/谁先叫改变；这用于验证 `when` 引用的角色事实与分支守卫没有自相矛盾，而不是用来判断“谁叫了某 token”（那是 pattern 位置决定的）。
- 未来若加 `*` 通配 token（未知座位/未知叫品）才需要真正的“座位归属”分析；当前体系没有这种状态。

**2.2 pattern 自动机与状态可命中/遮蔽**
- 把每个 state 的 compiled alternatives 转成 token 自动机（有限状态：已匹配 token 数；通配/量词为自环/区间）。对任意两状态做乘积：是否存在**合法叫牌序列**（bid 严格递增、合法 X/XX、以 ? 为决策点）同时匹配两者且 `patternSpecificity` 相同、priority 相同、守卫都可能成立？SAT → `AMBIGUOUS_STATE` 反例序列。比 L0 的“同签名”更强：能抓 `1H - P - ?` 与 `... 1H - ?` 之类长度不同但可能同分的组合。
- **可达性/有效性**：对每个状态，在抽象状态空间上搜索是否存在一条合法序列匹配它且 `state.when` 成立（叫牌事实只需跟踪：dealer/seat、本方/对方非 Pass 次数、最后叫品与归属、最高叫品、已用花色；状态空间有限）。不可达 → `UNREACHABLE_STATE`（区分“留给未来所以未接 children”的白名单）。同时计算**有效解析表**：每个抽象状态上实际被选中的 state 是哪个——若某 state 永远被更具体 state 遮蔽 → `SHADOWED_STATE`。
- `children` 前缀一致性（现有 `CHILD_PATTERN_MISMATCH` 18 条）应改为基于“抽象可达序列”的精确检查，消除抽象 pattern（`(2C|2D|2H)`）的误报。

### L3 单元格穷举（symbolic cells → 代表手牌全执行）

对每个状态：
1. 用 L1 求该状态各规则 `requires` 的原子约束（hcp 区间端点、各门长度边界、shape、holds 关键牌）划分出的**可行性单元格**：枚举规则子集的真假组合（规则数 ≤ ~15，先按原子做剪枝；每个可满足格子用 Z3 取一个模型手牌作为代表）。
2. 对每个代表手牌（+ 每个 `when` 场景）实际调用 `chooseBid`，断言：
   - 输出 ∈ `legalCalls`（不会非法）；
   - 命中 hard 时，所选项的 priority 是命中集合最大，且同 priority 只有同一叫品（无冲突）；
   - 软/降级路径符合层级契约；fallback 只在无候选时出现；
   - 输出与候选 trace 一致（`selected` 唯一、explain 与决策同源）。
3. 这个穷举在“单元格”层面覆盖全部手牌空间，比随机 fuzz 强得多，且只在少数代表性手牌上跑引擎，成本可控。

### L4 运行时约束与属性 fuzz（Step 0 起）

- **引擎硬防线**：`chooseBid` 的每个候选在进入裁决前过 `legalCalls`；非法输出在 dev/test 直接断言失败；`autoCall` 复用 `apply` 校验；`resolveContext` 歧义/冲突错误带状态与序列上下文。
- **属性测试**：任意随机合法牌 + 随机/自对弈历史：输出合法、确定性（同输入同输出）、无冲突崩溃、`explainBid` 与 `chooseBid` 一致、自对弈重放一致、GF 不变量（建立 GF 后本方不 Pass 小于成局定约）。
- **fuzz 常态化**：`npm run fuzz:bidding --deals 300 --seed 1`（Step 0 就是此脚本转正）进 CI 夜间；任何非法/冲突/fallback 率劣化 → 失败。
- 这类检查不是证明，但能以极低成本把“现实会撞到的路径”看住；证明交给 L1–L3。

### L5 有界模型检查（M4；只做关键时序不变量）

把“叫牌路径”按深度 k 展开：每步变量叫品 ∈ 35、行牌方由 dealer 决定、每步用 Z3 约束 `requires`/facts 选择规则/手牌（不同步的同一座位手牌共用 52 布尔变量）。对 k≤8–12 检查：
- 是否存在一条路径建立 `gameForce` 后本方在成局以下 Pass；
- 是否存在路径在所有规则都不命中却非 fallback；
- 是否存在路径产生同优先级冲突（这是 L1 的时序版，覆盖“不同轮次不同手牌”的交互）。
成本随 k 上升很快，只对核心不变量做、夜间跑；不追求全策略证明。日常由 L4 的运行时保证“即使规则有洞也不会出非法叫品/静默冲突”。

## 3. 不能形式化的部分 & 补偿

| 不能证明的事 | 例子 | 补偿 |
| --- | --- | --- |
| 桥牌语义正确 | 2/1 应叫点力写成 12+ 还是 13+；某约定叫含义是否主流 | 2/1GF 规则清单逐条确认 + 黄金集（需求反推）+ BB 557 对拍 + 盲审/悔恨工具（BB 有，我们 M3） |
| 约定叫前后一致性（人为语义） | 3H 是限制性加叫还是弱跳争叫；后续答叫是否配套 | 黄金集正反例 + 自动黄金（prefix 覆盖）+ 体系文档审阅 |
| 自定义脚本 evaluator | 作者写的任意函数 | 标 `encodable:false` → `inconclusive`；该规则退回采样/黄金覆盖 |
| 非功能（体验/性能） | 规则多于多少会卡、UI 难用 | 基准门禁 + 演练 |

**维护期流程建议（体系每次改动/发版前）**：
1. 保存/生成时：L0 静态（含合法性、歧义、约定矩阵）→ 必须 0 error；L1 Z3（conflict/gap/dead/unsat）→ error 拦截、gap 出工作单。
2. 合并前：`validate:systems` + 自动黄金 + `analyze:baseline`（BB/自对弈/黄金/性能对比）+ `gap-gate`。
3. 每日/发版：L2 状态可达/遮蔽 + L3 单元格穷举 + L4 fuzz（1000 副）+ 快照 diff（解释/候选/Alert 变化必须人工确认）。
4. 阶段 2 后：L5 有界模型检查。

## 4. 本次已核实的“验证缺口 → 手段”对照

| 已发生的问题 | 本应由哪层拦住 |
| --- | --- |
| 6 条非法规则（comp_1nt_*） | **L0** 静态合法性（立即实现，零依赖） |
| 引擎无 legalCalls 过滤 / autoCall 绕过（300 副 9 副非法） | **L4** 运行时防线 + 属性 fuzz（不是 Z3 的活） |
| 弱二 5-5 同优先级必崩（12 对/5 状态） | **L1** conflict 查询（SAT → 反例 5-5 手牌） |
| `rebid_1d_2x` 多分支缺守卫（2D-after-2H；早期误称“敌我混淆”） | **L0** `RULE_CALL_ILLEGAL`（已抓 6 条 comp_1nt + 2 条 weak2 续叫）+ **L2.1** 分支覆盖枚举（规则缺 `partner_last_call` 守卫告警）；Step 0 已用分支守卫+合法性过滤修复 `rebid_*_2x` |
| 57 条禁用约定无替代 | **L0** 约定矩阵枚举 |
| 排除后 fallback 51%（no-state 80%） | **L1** gap 反例手牌 + **L2.2** 状态可达/遮蔽 + 缺口报告工作单 |
| 黄金只覆盖 18/876 | 不是形式化问题 → 自动黄金 + 覆盖率门禁 |
| `explain/choose` 不一致、知识 shows/denies 归属错乱 | **L3** 单元格穷举断言 + L4 属性测试 |
| 阶段 2 仲裁可能选非法/不一致 | L1 候选合法 + L4 属性 + 仲裁 trace 快照 |

## 5. 落在哪个包与命令（实现规划）

- **`packages/bridge-analysis`**（L08 既有规划；动态 `import('z3-solver')`，只在 Node/CLI 加载，不进浏览器）：
  - `analyzeSystem(doc, { level: 'static'|'smt'|'full', budgetMs })`：返回 `issues[]`（code/ruleIds/stateId/反例手牌 PBN/unsatCore/conclusive/domain）。
  - 编码复用 `bridge-constraints` 的 evaluator `smt` 扩展点（L08 §5.2）。
- **`bridge-bench` CLI**：
  - `validate-systems`：L0 静态 + 黄金；`--formal` 追加 L1/L2；`--fail-on error`。
  - `analyze:systems --smt`：只跑 SMT 判定并输出工作单（除 L08 的 conflict/gap/unreachable，增加 dead/shadow/unsat/seat-scenario）。
  - `verify:engine`（新）：L3 单元格穷举 + L4 属性 fuzz；可 `--seed` / `--deals`。
  - `analyze:baseline` 集成这些计数（formal issues / gaps / dead rules）形成可对比快照。
- **服务端**：保存系统时同步跑 L0（毫秒级）→ 有 error 拒绝；L1/L2 异步缓存结果（按 system_id+version），在体系详情页“质量报告”展示冲突/gap/死规则/反例手牌；不阻塞普通浏览。
- **TDD 顺序（先写测试）**：
  1. `bridge-system` / `bridge-analysis` 测试先用**人工构造的小体系**（已知冲突、已知 gap、已知 unsat、已知歧义、已知分支守卫缺失、已知约定无替代）断言判定与反例手牌回声校验；
  2. 再用内置 2/1GF 跑：断言已知的 6 条非法规则、12 对冲突、57 条无替代、若干 gap 能被报出（先红），修完规则后变绿（Step 0/M1/M2）；
  3. L3 用 `resp_2d` 等已知冲突单元格先复现再验证修复。

## 6. 一句话回答

**规则森林可以做形式化验证，但要分层**：静态合法性/约定矩阵（立刻）→ 规则级 Z3（冲突、死规则、gap 反例、不可满足；最划算，M1 就上）→ 状态级分支覆盖与自动机（分支守卫、可达、遮蔽；M2 跟着 state v2）→ 单元格穷举与运行时/属性 fuzz（Step 0 起）→ 关键时序有界模型检查（M4）。它保证“改不坏内部一致性”，不保证“桥牌判断是对的”；后者靠规则清单 + 黄金/语料 + 对拍与审阅。两者合起来，才是体系维护的安全网。
