---
id: PD-001-02
title: D-001 · 02 架构与系统设计（总体架构 · 子系统 · 数据与接口 · 包拆分 · 对标 · LLM 层）
status: accepted
parent: D-001
created: 2026-12-31
last_updated: 2026-12-31
---

# D-001 · 02 架构与系统设计（总体架构 · 子系统 · 数据与接口 · 包拆分 · 对标 · LLM 层）

> 所属需求包：`D-001-practice-ground`（索引见 `README.md`）。本文件是该需求的架构与方案级设计；实现级细节在 `03-detailed/`。

## 1. 总体架构

```mermaid
flowchart LR
  subgraph B["浏览器（lib/core 纯函数 + 组件）"]
    DEAL["发牌器<br/>约束校验 · 拒绝采样 · 种子"]
    SYS["体系加载<br/>规则森林 → 状态图"]
    ENG["叫牌引擎<br/>定位 · 匹配 · 候选排除<br/>shows/denies · 推理链 · Alert"]
    UI["练习台<br/>叫牌卡 · 推断面板 · 推理链回放"]
    DD["双明手 Worker（复用）"]
    LOC[("IndexedDB<br/>游客练习记录")]
    DEAL --> UI
    SYS --> ENG
    ENG --> UI
    UI --> DD
    UI --> LOC
  end
  subgraph S["服务端（Next.js API + SQLite）"]
    P1["/api/practice/*"] --> DB[("practice_sessions<br/>含推理链 / 体系快照 / llm_json")]
    P2["/api/systems/*"] --> SYSDB[("bidding_systems")]
    P3["/api/admin/systems"] --> SYSDB
    P4["/api/practice/*/save-board"] --> BOARD[("boards / board_tags / 个人牌集")]
    CFG["settings：practice_access<br/>practice_require_login"] --> P1
    ADV["/api/practice/advice<br/>可选 LLM（默认关闭）"] -.-> P1
  end
  UI -->|"登录后落库 / 保存为牌局"| P1
  UI --> P4
  SYS -->|"读取公开/自有体系"| P2
  UI -.->|"可选：建议 / 润色"| ADV
```

分层沿用站点约定：`lib/core` 放纯函数领域层（发牌、体系解析、规则匹配、约束推理、练习状态机），不依赖 DOM/Node/DB；`lib/server` 是唯一数据访问层；页面/API 共用同一套领域函数。重计算在浏览器完成，服务端只做持久化、权限、体系存储与可选 LLM 代理（规则引擎本身不依赖服务端）。

> 说明：领域能力按 D25 拆成一组 npm workspace 独立包（`packages/bridge-*`，见 `02-architecture.md` §3）；上图里的 DEAL/SYS/ENG 分别对应 `bridge-deal` / `bridge-system` / `bridge-engine` 等包；hayato 只做 UI、存储与 Worker 适配。


## 2. 系统设计

### 2.1 发牌器（能力 ≥ redeal）

- `parseDealSpec(spec)` 校验；`dealConstrained(spec, { seed, accept })` 返回 `{ deal, attempts, seed }`；批量 `simulate(spec, n, hooks)` 返回统计与牌集。
- 条件模型：每座位 `hcp: [min,max]`、`suitLengths`、`shape`（Shape 代数或模板）、`cards`（指定牌 / 整手 predeal）、`evaluators`（可插拔求值器）、`dd`（双明手后置条件）；统一约束求值器（与叫牌推理的 `constraints.ts` 同一套）。
- 拒绝采样 + 尝试上限；不可满足时报「约束过紧」，并依据拒绝样本给出**最可能冲突的约束**，不静默放宽；随机源可注入（mulberry32(seed)），记录 seed 保证可复现。
- 发牌约束与 `shows/denies` 使用**同一套约束表达式求值器**（HCP、花色长度、牌型、特定牌、逻辑与/或/非、对本座位/搭档/对手约束的引用），发牌与推理共用，避免两套语义漂移。
- **Shape 代数**：`(4333)`、`(4432)`、`(5332)`、`x` 通配、`T/J/Q/K` 表示 10–13 张、集合加减（如 `Shape("(54)xx") - Shape("(54)(40)")`）、`balanced` / `semibalanced` 预置。
- **Evaluator 注册表**：向量可加函数（HCP 4-3-2-1、controls 2-1、top3 1-1-1、LTC、quick tricks…与自定义权重），注册后可在条件/脚本里引用。
- **predeal**：整手固定（`- 96532 A864 T962` 风格）或单张/部分花色固定。
- **脚本层（沙箱）**：`accept(deal)`、`initial()`、`do(deal)`、`final(n)` 四个钩子；浏览器/CI 用 Worker 或受限上下文运行（无网络、无文件、超时中断、确定性 RNG 注入）；结构化条件里可用 `advanced.script` 写 `accept`；CLI 批处理输出 NDJSON。
- **SmartStack**（阶段 2）：单座位“形状 + 可加求值器区间”的稀有组合，先预计算条件概率再按分布直接发牌（兼容其他 predeal），不满足时退化回拒绝采样。
- **DD 过滤**（阶段 2）：`accept` 内或后置条件调用注入的 solver（浏览器现有 `bridge-dds` Worker、CLI 适配器）；支持“只发 4S 能成的牌”；无 solver 时明确报不可用，不静默当作满足。
- **统计输出**：`do/final` 汇总 HCP 直方图、Shape 频率、均值等；内置常用统计（比 redeal 开箱更多）。
- 纯 TS 纯函数，浏览器 Worker 与 Node CLI 共用；进度回调与取消。

#### 2.1.1 与 redeal 对照（它有的必须有，另加超越项）

| redeal 能力 | 我们 | 阶段 |
| --- | --- | --- |
| 随机发牌满足自定条件 | 结构化 DSL + 统一约束求值器 | 1 |
| Dealer 风格脚本：`accept/initial/do/final`（Python） | 沙箱 JS/TS 脚本同名钩子 + `accept` 表达式；不兼容 Python 语法（语义等价，可迁移重写） | 1 |
| `predeal` 固定手牌/部分花色、`-S/-N/-E/-W` | `predeal` + `cards` 规格；Web 表单 + CLI 参数 | 1 |
| `Shape` 表达式与集合运算（`(4333)`、`x`、`T/J/Q/K`、加减） | 同能力（Shape 编译器 + 穷举单测） | 1 |
| `Evaluator` 向量可加求值器（HCP / controls / top3 / 自定义） | `Evaluator` 注册表，内置 HCP/controls/top3/LTC/quick tricks 等 | 1 |
| `SmartStack(shape, evaluator, range)` 稀有牌型加速 | 同能力（概率预计算 + 拒绝采样退化） | 2 |
| DD 结果 `dd_tricks / dd_score / dd_all_tricks` | `SolverAdapter`：浏览器 `bridge-dds`、CLI、可替换；`accept` 内使用 + 后置过滤 | 2 |
| `Deal.prepare(predeal)` 程序化迭代发牌 | `dealConstrained` / `simulate` + 迭代器 API | 1 |
| 输出格式（紧凑/长图）、`Tries` 计数、GUI | 练习台发牌面板 + CLI `--format=long`；`attempts` 计数；浏览器即 UI（不做 Tk 桌面） | 1 |
| `--accept` 命令行、脚本文件 | CLI 参数 + 脚本文件 | 1 |
| 缺 DDS 时优雅不可用 | 同（明确报错/降级，不伪造） | 2 |
| **超越项（redeal 没有）** | | |
| 统一约束语义 | 发牌 / 叫牌 shows-denies / 体系校验三处同一求值器，避免“发出来的牌与推理语义不一致” | 1 |
| 可复现种子 | seed 记录 + 同 seed 同牌 | 1 |
| 不可满足诊断 | 拒绝样本违反统计，指出最可能冲突的约束 | 1 |
| 双入口集成 | 浏览器 Worker + CLI 共用；发牌条件直接作为练习场预设 | 1 |
| 差分分布测试 | 与 redeal/endplay 同约束抽样对比（卡方/边际分布） | 2 |

> redeal 的脚本是 Python，可写任意逻辑；我们的沙箱脚本用 JS/TS 表达同等能力（遍历手牌、调用 Evaluator/Shape/DD、任意条件），不兼容 Python 语法；迁 redeal 脚本时用结构化 DSL + JS 重写，不承诺运行原脚本。

**实例：发牌请求**

```json
{
  "template": "nt_opening_practice",
  "seed": 20261231,
  "dealer": "N",
  "vulnerability": "None",
  "seats": {
    "S": { "hcp": [15, 17], "shape": "balanced" },
    "N": { "hcp": [8, 15], "suitLengths": { "S": [4, 5] } }
  },
  "cards": { "SA": "S" }
}
```

> `template` 是一个具名预设，展开后即 `seats` 的约束集（预置模板示例：`nt_opening_practice` = 南家 15-17 均型，其余三家无约束）。实际返回会带 `attempts` 与 `seed`，同 seed 必得同牌。

### 2.2 体系模型：规则森林 + 共享子树 + 规范状态键

**一句话**：作者看到的是森林（好组织、好编辑）；引擎跑的是状态图（好定位、好转置、好校验）。

**结构**：一套体系 = 元信息（`config` 体系开关）+ 约定叫清单 + 规则森林 + 共享子树模板。

- **情境树**：开叫树、1NT 后续树、开叫花色后的应叫树、再叫树、争叫/加倍竞争树、满贯探索树等。
- **节点（state）**：一个叫牌情境。节点下按 `priority` 排列规则；规则字段：
  - `when`：**叫牌事实**（硬门槛，不是手牌）——座位、是否 pass 过、局况、`my_role`（opener/responder/overcaller/advancer…）、`partner_suit`、`unbid_suit`、`cheapest_in_suit`、是否逼叫中、对方是否阻击过、`rebid_count`、约定叫是否启用、体系 `config` 开关。
  - `requires`：**手牌约束**（HCP、花色长度、牌型、特定牌、逻辑运算、对已累积约束的引用）。
  - `call`：叫品（Pass / X / XX / 各阶花色与 NT）。
  - `shows`：正向显示（可被求值、可被描述）。
  - `denies`：**显式**否认（约定叫隐含否认，如“1NT 开叫否认 5 张高花”按 `config`）。
  - `alert`：是否 Alert + 提示文案。
  - `establishes`：`forcing` / `game_force` / `agreed_suit` / `asking`（问叫生命周期）。
  - `explain`：理由模板。
  - `children`：后续子树（节点引用或共享子树 `@name`）。
  - `convention`：所属约定叫 id（有它则受约定叫开关控制）。
- **共享子树**：把“同一段后续叫牌”抽成带角色参数的模板（如 `@nt_opening_response`：谁开叫 1NT、谁应叫），多棵树用 `children` 引用，不重复抄。**角色参数要在匹配时绑定**（opener/responder/asker/replier），否则共享不成立。
- **规范状态键（stateKey）**：运行时的具体状态 = `(dealer, vulnerability, 每叫的绝对座位与叫品, 约定叫/配置摘要)`，计算时**剥离前导 Pass**（“谁 pass 过”由叫牌史推导成 `when` 条件，不把 P-P-1NT 与 1NT 拆成两个状态，但保留每个叫品的绝对座位，所以 `P-P-1NT` 与 `1NT` 的 stateKey 仍不同——它们不是同一个叫牌）。用途：缓存、重放、定位，以及检测“同一状态被不同情境树以不同规则定义”的结构冲突。
- **模式匹配**：情境用 `pattern`（如 `1NT - ?`、`1(H|S) - P - ?`、`bid<2H`、`...` 开放前缀）匹配叫牌序列；多个情境都能匹配时按**特异性**取最具体者（锚定 > 开放前缀 > token 数，再按定义顺序）；同特异性冲突 → 报错。
- **叫牌结果唯一性**：同一节点按优先级取第一条命中规则；同一优先级两条规则同时命中 → 配置错误（引擎、加载校验、编辑器三处都报）。
- **派生 denies（D33）**：在“解释某个叫品”的上下文里，**当 `when` 门槛成立、被跳过的更高优先级规则（叫品不同）的 `requires` 取反**，自动成为该叫品的否认，带 `weight: strong|soft` 与 `derived_from_rule`。范围限定：**同一解释上下文内**、**仅对使用该体系的一方**（对手按自然读法 + 用户输入的解释）；`when` 不成立的规则不参与派生（例如约定叫关闭时不派生相关否认）。派生 denies 在编辑器里可审阅，可提升为显式 denies 或关闭。
- **约定叫**：独立单元（`id/name/enabled/trigger/说明`），启用时把对应规则插入森林；开关随体系默认 + 本局覆盖。
- **同一叫品多规则**：描述符更新取 `anyOf`（多条规则都能产生该叫品）；解释/Alert/逼叫状态以优先级最高者为“主解读”。
- **体系版本与快照**：每次保存递增 `version`；练习记录保存当次体系快照（森林 JSON + 约定叫开关），后续编辑不影响历史回放。

**实例：规则 DSL（示意，不是最终桥牌内容）**

```yaml
id: natural_2over1
name: 2/1 Game Forcing
version: 1
config:
  nt_with_5m: false       # 示例配置：本体系 1NT 不含 5 张高花
  two_over_one_suit_length: 5
conventions:
  stayman: { enabled: true }
  support_double: { enabled: true }
  rkc_1430: { enabled: true }

states:
  - id: st_nt_opening
    pattern: "1NT"                    # 目录里另挂 expand / when 由模板生成
    rules:
      - id: r_open_1nt
        priority: 100
        when: { passed_hand: "allowed", config: { nt_with_5m: false } }
        requires: { hcp: [15, 17], shape: "balanced" }
        call: "1NT"
        shows: { hcp: [15, 17], shape: "balanced" }
        denies:
          - text: "5 张以上高花"
            constraint: { any_of: [ { suits: { H: [5, 13] } }, { suits: { S: [5, 13] } } ] }
        alert: false
        establishes: { forcing: "none" }
        explain: "均型 15-17 点开叫 1NT"
        children: ["@nt_opening_response"]

  - id: st_support_double_ctx
    pattern: "1D - P - 1S - (2C)"
    rules:
      - id: r_support_double
        priority: 95
        when: { convention_enabled: "support_double" }
        requires: { suits: { S: [3, 3] }, hcp: [12, 21] }
        call: "X"
        shows: { suits: { S: [3, 3] }, hcp: [12, 21] }
        alert: { is_alert: true, text: "支持性加倍：恰好 3 张黑桃支持" }
        establishes: { forcing: "one_round" }
      - id: r_rebid_2d
        priority: 80
        requires: { suits: { D: [6, 13] } }
        call: "2D"
        shows: { suits: { D: [6, 13] } }
        # 开叫人叫 2D 且 support_double 已启用时，引擎派生否认：
        # “不满足「恰好 3 张黑桃 + 12-21 点」的完整条件”

templates:
  nt_opening_response:               # 共享子树：可被多棵树用 children 引用
    params: { opener: "bidder", responder: "next" }
    states:
      - pattern: "1NT - ?"
        rules:
          - id: r_nt_stayman_2c
            priority: 90
            when: { convention_enabled: "stayman" }
            requires: { hcp: [8, 19] }
            call: "2C"
            shows: { hcp: [8, 19] }
            alert: { is_alert: true, text: "Stayman：8+ 点，问 4 张高花" }
            convention: "stayman"
            children: ["@nt_stayman_reply"]
```

**森林与共享子树（按需 DAG）示意**

```mermaid
flowchart TD
  subgraph AUTH["作者视图（规则森林）"]
    T1["开叫树"] --> N1["1NT 开叫"]
    T1 --> N2["1♠ 开叫"]
    T2["应叫树"] --> N3["1♠ 应叫 / 应叫树节点"]
    N1 -->|"children: @nt_opening_response"| SUB1["共享子树<br/>@nt_opening_response"]
    T3["1NT 应用（转置/竞争树）"] -->|"同一引用"| SUB1
    N2 -->|"children: @suit_opening_response"| SUB2["共享子树<br/>@suit_opening_response"]
    N3 -->|"children: @suit_opening_response"| SUB2
  end
  subgraph RUN["运行时（状态图，按 stateKey 定位）"]
    K1["stateKey(1NT, 无竞争)"] --> K2["stateKey(1NT-2C)"]
    K1 --> K3["stateKey(1NT-2D)"]
  end
  AUTH ==>|"加载时展开模板 + 绑定角色参数"| RUN
```

> `nt_opening_response` 只写一份，`1NT 开叫` 和「后续 1NT 情境」都引用它；模板里的 `opener/responder` 绑定到实际座位后，`when` 条件才能判定。转置与竞争序列靠 stateKey 归并，而不是到处复制规则。

### 2.3 叫牌引擎

- 输入：体系、叫牌历史、座位/局况、各座位约束上下文、本手牌、座位与搭档关系、本局 config 与约定叫开关。
- **两个对外等价操作**（与 BridgeBidder 同名对齐）：`chooseBid(...) -> CallDecision`、`explainBid(...) -> Explanation`；二者与 `analyze` 共用同一份 `Analysis / DecisionSetup`，保证「解释与决策同源」。
- **裁决分层（D35）**：
  1. **硬匹配**：`when` 全过 + `requires` 全满足；命中多条按 `priority` 取最高；**同优先级两条同时完全命中 = 配置错误**（D7 不变，引擎/校验/编辑器三处报）。
  2. **软拟合**：没有完全命中时，对边界候选按拟合度打分（见 5.3.1），过下限者进入候选；最高分走快速路径。
  3. **模拟仲裁**：前二混合分差 < 0.25 且至少两个候选过下限 → 一致性采样 + 双明手 + IMP（见 5.3.3）；显著性不达标不推翻，平局偏向更可描述的候选 / 更高优先级。
  4. **fallback 层**：候选永不为空（Pass / 最便宜加叫 / 3 阶以下新花 / 有挡张最便宜 NT / 技术性或惩罚性加倍 / forced relay）；全部标 `isFallback: true`，**不发明约定叫**；出现 fallback 即计入语料门禁的「未讨论」。
- 每步：规范化 stateKey → 匹配情境取最具体者 → 规则匹配与裁决（上四层）→ 计算派生 denies → 更新约束上下文与 `establishes` → 产出决策。
- 输出 `CallDecision`：
  - `call`（最终叫品）
  - `ruleId` / `explain`（人类可读理由）
  - `alert`（是否 Alert + 提示文案）
  - `candidates[]`（候选、优先级、来源 `rule | fallback`、拟合分、状态 chosen/excluded 与原因：`when` 未过 / `requires` 不满足并带差值 / 优先级低于选中者 / 仲裁落败）
  - `softFit`（软拟合分与阈值判定；仅无完全命中时出现）
  - `arbitration`（若进入仲裁：触发原因、候选、样本数、meanImp / stderr、是否推翻、是否降级、seed）
  - `inference`（本叫新增 shows、派生/显式 denies、更新后各座位约束摘要、`establishes` 变化）
  - `source: 'user' | 'rule' | 'llm'`
- **no-match**：第一版要求完整覆盖；运行时若仍 no-match，不猜、不静默 pass，界面显式提示「引擎无匹配规则（体系缺陷）」并记录，作为缺陷修复，不能当作正常路径。
- **未讨论叫品**：用户选了一个体系没定义的自然叫品 → 标记 `undiscussed`，约束只按「自然读法」提供粗粒度解释（不伪装成体系规则），供推断面板与复盘显示（见 D31 / `02-architecture.md` §4.3）。
- **冲突**：同优先级多命中 → 报「规则冲突：规则 A 与规则 B」，定位到编辑器节点。
- **撤回/重放**：每步增量保存 `decision + 更新后的上下文`（或事件溯源重算）；撤回 N 步即截断上下文；重放一致性作为断言（见 5.11）。
- 用户座位：由用户点击叫牌卡；引擎座位（搭档/对手）自动产出决策并记录推理链；用户座位**不自动用模拟仲裁代叫**（仲裁只可作为可选建议显示）。

**决策流水线**

```mermaid
flowchart TD
  A["输入：体系 + 叫牌史 + 座位/局况 + 手牌 + config"] --> B["规范化 stateKey<br/>剥离前导 Pass · 保留绝对座位"]
  B --> C["按 pattern 匹配情境，取最具体者"]
  C --> D["规则按 priority 降序：when 硬门槛 → requires 精确求值"]
  D --> E{"完全命中的规则？"}
  E -->|"唯一最高优先级"| I["快速路径：确定叫品"]
  E -->|"同优先级多条"| ERR["配置错误：定位节点与两条规则"]
  E -->|"没有"| F["软拟合：sigmoid 边界打分<br/>否定锐化 · 可数阈值锐化"]
  F --> G{"最高分 ≥ 0.9<br/>或与第二名差 ≥ 0.25？"}
  G -->|"是"| I
  G -->|"否，前二都过下限 0.25"| H["模拟仲裁：一致性采样 + DD + IMP<br/>显著性检验 · 时间预算 · 可降级"]
  H --> I
  F -->|"全部低于下限"| FB["fallback 层：标注 isFallback<br/>不发明约定叫"]
  FB --> I
  I --> J["派生 denies：同情境、被跳过且 when 成立的更高优先级规则"]
  J --> K["更新约束上下文（仅本方体系）<br/>更新 establishes：逼叫 / 约定将牌 / 问叫"]
  K --> L["产出 CallDecision：call / ruleId / explain / alert<br/>candidates / softFit / arbitration / inference"]
```

**实例：一次引擎叫牌的 `CallDecision`**

> 情境 `1D - P - 1S - (2C)`，开叫人（相对角色）有 6 张方块、恰好 3 张黑桃、12 点，体系启用了支持性加倍。

```json
{
  "call": "X",
  "ruleId": "r_support_double",
  "explain": "支持性加倍：恰好 3 张黑桃支持，12-21 点",
  "alert": { "isAlert": true, "text": "支持性加倍：恰好 3 张黑桃支持" },
  "source": "rule",
  "candidates": [
    { "call": "X",  "ruleId": "r_support_double", "priority": 95, "status": "chosen" },
    { "call": "2D", "ruleId": "r_rebid_2d", "priority": 80, "status": "excluded",
      "reason": "条件满足（D 6 张），优先级低于 X；保留为备选" },
    { "call": "3D", "ruleId": "r_jump_3d", "priority": 70, "status": "excluded",
      "reason": "requires.hcp 要求 [15,17]，实际 12（near-miss，差 3）" }
  ],
  "inference": {
    "shows": { "S": [3, 3], "hcp": [12, 21] },
    "derivedDenies": [],
    "descriptors": {
      "opener": { "hcp": [12, 21], "suits": { "S": [3, 3], "D": [5, 13] } },
      "responder": { "hcp": [6, 99], "suits": { "S": [5, 13] } }
    }
  }
}
```

同一情境下若开叫人叫了 `2D` 而不是 `X`，派生否认会出现在 `inference.derivedDenies`：

```json
{
  "call": "2D",
  "ruleId": "r_rebid_2d",
  "inference": {
    "derivedDenies": [
      {
        "fromSkippedRule": "r_support_double",
        "text": "否认「恰好 3 张黑桃支持（12-21 点）」",
        "constraint": { "not": { "and": [ { "suits": { "S": [3, 3] } }, { "hcp": [12, 21] } ] } },
        "scope": { "context": "st_support_double_ctx", "trustedSide": "NS" }
      }
    ]
  }
}
```

**实例：进入模拟仲裁时的输出（片段）**

> 前二候选 `3S` / `4S` 混合分差 0.18 < 0.25，进入仲裁；预算内抽 24 副一致性牌局 + 双明手 + IMP。

```json
{
  "call": "4S",
  "ruleId": "r_1s_4s_game",
  "source": "rule",
  "arbitration": {
    "trigger": "top2Margin=0.18 < 0.25",
    "candidates": ["3S", "4S"],
    "samples": 24,
    "timeBudgetMs": 1500,
    "result": {
      "3S": { "meanImp": 0.0, "stderr": 0.0 },
      "4S": { "meanImp": 1.6, "stderr": 0.7 }
    },
    "decisionRule": "gain > 1.5×stderr 且 ≥ 0.4 IMP",
    "overturned": true,
    "degraded": false,
    "seed": 20261231
  }
}
```

**约束上下文累积（推理链）**

```mermaid
sequenceDiagram
  participant E as 引擎（对 N 的解读）
  participant S as S（用户）
  Note over E,S: 叫牌开始：1NT（N）→ 2♣（S）→ 2♦（N）
  E->>E: N 叫 1NT：shows hcp[15,17] 均型<br/>显式 denies 5 张高花（因 nt_with_5m=false）
  S->>E: S 叫 2♣（Stayman，Alert：8+ 点，问 4 张高花）
  E->>E: 记录 S：hcp[8,19]；alert 记录在案
  E->>E: N 叫 2♦：命中 stayman_reply_no_major<br/>shows 无 4 张高花；derived denies 4 张红桃/4 张黑桃
  E->>S: 2♦ 的 shows/denies 写入上下文，供 S 下一叫与推断面板读取
```

**推理链（复盘用，逐步可回放）**

| 步 | 座位 | 叫品 | 命中规则 | 新增 shows | 新增 denies（显式/派生） | 候选与排除 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | N | 1NT | `r_open_1nt` | 15-17 HCP，均型 | 显式：5 张以上高花 | 1♣（12-21，非均型条件不满足） |
| 2 | S | 2♣ | `r_nt_stayman_2c` | 8+ HCP | — | 2♦ 转移（要求 5+ 红桃，S 无） |
| 3 | N | 2♦ | `r_stayman_reply_2d` | 无 4 张高花 | 派生：无 4 张红桃/黑桃 | 2♥/2♠（要求 4 张高花，N 无） |

> 每一步的候选集都保留“为什么被排除”，这就是练习时用户看到的“引擎为什么这么叫”。

#### 2.3.1 约束求值、软拟合与可插拔 evaluator

- 约束谓词：HCP、花色长度、牌型、特定牌、逻辑与/或/非、对本座位/搭档/对手累积约束的引用；`when` 是叫牌事实（座位、是否 pass 过、局况、角色、同伴叫过的花色、未叫花色、最便宜花色、是否逼叫中、对方是否阻击、rebid 次数、约定叫/配置开关），**永不参与软分**（不满足即排除）。
- 可插拔 evaluator（`registerEvaluator`，零引擎改动）：hcp、total_points、rule_of_20、rule_of_15/26、ltc、suit_quality、stoppers、controls、quick_tricks… 在 DSL 的 `evals` 引用。
- 软拟合（仅在没有完全命中时启用）：每个原子约束给 0..1；区间外按距离衰减（起点与其校准一致：1 HCP 差 ≈ 0.8、1 张长度差 ≈ 0.35，再用我们的黄金集标定）；`not` 锐化（命中被否认条件 ≈ 0.1，“接近被否认”不罚）；可数门槛（将牌张数、LOTT）锐化 sigma（其教训：7 张“配合”不能以 0.8 越过 8 张门槛）；合取相乘、析取取最大。
- 阈值：完全命中 = 1.0；≥ 0.9 快速路径；0.25 下限（低于视为不合理，不进仲裁）；同叫品多规则 `anyOf` 合并描述符，主解读取最高优先级。

#### 2.3.2 候选生成与 fallback 层

- 候选 = 当前情境规则 + 代码层通用 fallback（不进 YAML 知识库）；规则候选带 ruleId / priority / shows / establishes / 拟合分；fallback 带 `isFallback` 与自然读法说明。
- fallback 清单（对齐）：Pass、最便宜加叫、3 阶以下新花（建设性无竞争时一轮逼叫）、有挡张最便宜 NT、技术性/惩罚性加倍、forced relay；**不生成约定叫兜底**（无扣叫兜底）；fallback NT 不超过 3NT、加叫不超过成局。
- 我们的加严：完整体系要求黄金集与语料门禁中 fallback 计数 = 0（目标 0，超出即失败）；运行期 fallback 在 UI 标「未讨论」，推断面板只给自然读法。

#### 2.3.3 模拟仲裁与一致性采样

- 触发与预算：前二混合分差 < 0.25 且 ≥ 2 候选过 0.25 下限；候选 2–4 个；时间预算默认 1.5s（可配）；超时/样本不足 → `degraded: true` 并保留快速路径结果。
- 一致性采样 `sampleConsistentDeals`：固定本手牌；其余 39 张按搭档/对手描述符箱有针对性发出（对方有约束时偏置发牌），否则拒绝采样；**搭档叫牌用确定性快速路径重放**（必须被引擎精确复现 → 自动强制所有正/负推断），**对手按描述符约束**（对手不使用我方体系）；带墙钟预算与降级标记。
- 评估：每个候选从当前状态 rollout 到叫牌结束（全桌确定性快路径 + 确定平局规则）→ 复式计分（`scoring.ts`）→ IMP；对比快速路径结果。
- 双明手：`SolverAdapter` 由外部注入（浏览器 `bridge-dds` Worker、CLI 适配器）；有启发式 fallback 并标注；批量预取缓存；接口可替换（与 BridgeBidder 的 `DDEvaluator` 协议等价）。
- 判据：推翻快速路径需要 mean IMP gain > 1.5×标准误且 ≥ 0.4 IMP；否则保留快速路径；平局偏向更可描述的候选（描述符箱更紧）→ 再按优先级。缓存键 `(auction, perspective, explanations)`；采样用 `(seed, step)` 派生，可复现。
- 可解释：`CallDecision.arbitration` 全量输出（见上例），复盘可看；用户座位不自动仲裁，只可在可选建议里展示。

#### 2.3.4 模板展开、模式与配置

- 加载期模板展开：`expand`（`$M` 等变量）、`expand_pairs`（转移叫成对：2♦→♥ / 2♥→♠，避免笛卡尔积错配）、派生 `$oM`；YAML 重复 key 直接报错（不静默丢约束）。
- `pattern` 剥离前导 Pass；座位 / 是否 pass 过 / 局况是 `when` 条件（不是 token）；多个情境匹配按特异性（锚定 > 开放前缀 > token 数，再按定义顺序）；同特异性冲突报错。
- 配置开关（体系 `config`，可本局覆盖）：`nt_with_5m`、`forcing_nt`、`two_over_one_suit_length` 等；`conventions` 逐项开关；`when` 可读 `config` 与 `convention_enabled`。
- `establishes`：`forcing`（none / one_round / game_forcing）、`game_force`、`agreed_suit`、`asking`（问叫生命周期：答叫清除、发起设置）；驱动逼叫纪律（GF 不得 pass 出局、过滤放弃同伴逼叫的 pass）。

#### 2.3.5 引擎参数配置（D40）

软拟合权重、阈值与仲裁门槛都不是写死在代码里的魔数，而是**有类型的配置**：默认值内置、可覆盖、带校验、随决策快照保存。

- 配置结构 `EngineConfig`（`bridge-engine` 导出，zod schema；字段名暂定）：
  - `softWeights`：`hcpPerPoint` 0.8、`lengthPerCard` 0.35、`missingCard` 1.0、`shapePerCard` 0.35、`notHit` 0.9、`countThresholdSigma` 0.6；
  - `fastPath`：`fullMatch` 1.0、`fastThreshold` 0.9、`candidateFloor` 0.25；
  - `arbitration`：`enabled` true（用户座位默认 false）、`marginTrigger` 0.25、`minCandidates` 2、`maxCandidates` 4、`samplesPerCandidate` 24、`gainStderrMultiplier` 1.5、`minGainImps` 0.4、`timeoutMs` 1500。
- **取值优先级**（高 → 低）：本局覆盖（练习开始页高级选项）→ 站点配置 → 内置默认。练习记录存 `engine_config_snapshot`，回放/复盘按快照重放，不用当前配置。
- **站点配置入口**：后台「站点设置 → 练习场 → 引擎高级参数」，存 `settings` key `practice_engine_config`（JSON，zod 校验后入库，非法值拒绝并提示）；仅管理员可改，改动对之后的新叫牌即时生效（历史不受影响）；界面折叠展示并标注当前生效值与来源（默认 / 站点 / 本局）。
- **默认值怎么来**：阶段 1 先用上述默认值跑通并**采集分布**（各层命中率、软拟合分分布、仲裁触发率/推翻率/耗时）；随后用调参脚本在黄金集 + 固定种子语料（同牌集配对）上扫描候选参数，输出阈值敏感度与质量指标报告 → 选定一组写入内置默认，经确认后生效。调参需留 held-out 牌集校验，防止对黄金集过拟合。
- 超时/无 solver 时 `degraded: true`，保留快速路径结果并在 `CallDecision.arbitration` 标注。

### 2.4 练习台交互

- 布局：牌桌（自己的牌明牌，其他三家按模式隐藏）+ 叫牌卡 + 叫牌进程条 + 展开式推断面板 + 推理链入口。
- **Alert**：带有 alert 的叫品在叫牌进程条中显示 Alert 标记（如红色小圈/“Alert”徽标），**悬浮（桌面）或点按（移动端）**显示提示文案；自己搭档与对手的 Alert 均可见（练习场景下便于学习）。
- **推断面板**（默认收起）：展示每个座位当前的 shows/denies 约束摘要（如「1NT：15-17 HCP，均型；否认 5 张高花」），并标注哪些来自本条规则、哪些是累积、哪些是派生否认。
- **叫牌进程条**可点击历史叫品回溯查看该步的规则与推理（只读）；撤回按钮回退到选中节点（5.3）。
- 引擎代叫时展示该步的规则理由（可折叠），避免“黑盒”。

### 2.5 练习流程与复盘

```mermaid
stateDiagram-v2
  [*] --> Setup: 选模式/座位/发牌条件/NS·EW体系与开关
  Setup --> Dealing: 发牌（seed 可复现）
  Dealing --> Auction: 交替叫牌（用户/引擎）
  Auction --> Auction: 用户叫牌 / 引擎代叫（含 Alert、推理链、约束更新）
  Auction --> AuctionEnd: 三 Pass / 定约确定
  AuctionEnd --> PromptDD: 提示「是否查看双明手」
  PromptDD --> Review: 查看（4×5表 + Par + 实际定约对比 + 推理链回放）
  PromptDD --> AuctionEnd: 不看，继续下一副
  Review --> SaveBoard: 可选保存为牌局
  Auction -->|"撤回至任意节点"| Auction
```

- 叫牌结束（复用 `auction.ts` 合法性/结束判定）后非阻塞提示查看双明手；查看时复用现有 DDS Worker 与展示组件。
- 复盘视图内容：4×5 双明手定约表 + Par + 最佳定约；我方实际定约与双明手结果（墩数/得分）对比；整副叫牌的推理链回放（每步：命中规则、候选、被排除原因、shows/denies 累积、Alert 文案）。
- 撤回重练与换 EW 体系重开同一副牌（用同一 seed/牌局）。

### 2.6 体系管理与可视化编辑器

- 预置体系（2/1GF、简单精确）：内置、`is_builtin=1`，普通用户只读；**仅管理员可在后台编辑**（改完版本递增，影响后续新练习默认引用）；普通用户点击「复制为我的体系」得到可编辑副本。
- 用户体系：可建多套；基于预置或复制其他公开体系；可改名称/描述；公开/私有开关；公开后出现在 `/systems`，匿名可看详情、登录后可复制；私有仅本人（+管理员）可见。
- 可视化编辑器（第一版）：
  - 左侧**规则森林树视图**（情境树 → 节点 → 规则 → 叫品子树），显示节点/规则匹配状态与告警（冲突、未覆盖、缺少 alert 等）。
  - 右侧**规则表单**：`when` 叫牌事实门槛、`requires` 手牌约束、叫品、shows/denies 编辑（含**派生 denies 预览**，可提升为显式）、Alert 文本、explain、优先级、约定叫归属。
  - 顶部**校验/试叫**：「用一手牌 + 叫牌序列试叫」实时看命中规则与推理链；保存前必须通过静态校验。
  - YAML 作为高级视图/导入导出，不做手工编辑的唯一入口。
- 权限：编辑/删除仅所有者（预置体系仅管理员）；公开切换仅所有者；管理员可下架违规公开体系。

### 2.7 练习记录与保存为牌局

- 开关：`settings` key `practice_require_login`（默认 `'0'`）；后台「站点设置」可切换。开启后练习页与练习写接口要求登录。
- 记录：
  - 游客：IndexedDB（新 store，如 `hayato-local` 新 store `practice`），含完整推理链与牌局；仅本机可回看。
  - 登录用户：`practice_sessions` 落库，字段见 5.8；可回看/重放/重新打开。
  - 可选 LLM：输出与模型/prompt 版本一并存 `llm_json`，重放以记录为准，不重新调用。
- 保存为牌局：写入 `boards`，默认归属主空间个人牌集；自动附加「练习场」标签（`tags` 预置 `practice`，`board_tags.source='manual'`）并写 `saved_board_id` 关联；待审核用户禁止保存并提示；无个人牌集时给出明确错误。保存后可在工作台正常复盘、打标签、导出。

### 2.8 数据模型与迁移（草案，实现时定稿）

> 定稿见 `03-detailed/P01-data-model.md`（表/索引/JSON 契约/IndexedDB）。与下面草案的主要差异：新增 `bidding_system_versions`（历史版本表，session 引用 `(system_id, version)` 而非内嵌快照）、`decisions_json` 合并 `reasoning_json`、`practice_sessions.user_id NOT NULL`（游客只存 IndexedDB）、新增 `status` / `play_json`（打牌预留）、体系软删除字段；接口契约以 `03-detailed/P02-api.md` 为准。

迁移 `db/migrations/v2_01_practice.sql`（仅新增，不改旧表结构）：

- `bidding_systems(id, slug UNIQUE, name, description, owner_user_id NULL REFERENCES users(id) ON DELETE SET NULL, is_builtin INTEGER DEFAULT 0, base_system_id NULL, definition_json, conventions_json, is_public INTEGER DEFAULT 0, version INTEGER DEFAULT 1, created_at, updated_at)`
  - 预置体系可由迁移或启动时幂等写入（或随代码种子，推荐与 `DEFAULT_BOARD_TAGS` 类似由代码提供默认并在库中留可编辑行，具体实现时定）。
- `practice_sessions(id, user_id NULL, mode, seat, dealer, vulnerable, seed, deal_spec_json, deal_json, ns_system_id NULL, ns_system_snapshot_json, ew_system_id NULL, ew_system_snapshot_json, ns_overrides_json, ew_overrides_json, auction_json, reasoning_json, dd_json NULL, llm_json NULL, saved_board_id NULL, created_at)`
- `settings` 增 key `practice_require_login`（代码缺省 `'0'`）与 `practice_access`（见 `05-release.md` §1）。
- `tags` 增预置标签「练习场」slug `practice`（迁移中 `INSERT OR IGNORE`，并同步 `src/lib/core/tags.ts` 兜底目录）。

### 2.9 页面与接口（草案）

| 页面 | 说明 |
| --- | --- |
| `/practice` | 练习台：设置（模式/座位/发牌条件/NS·EW体系与约定叫开关）→ 发牌 → 叫牌 → 双明手提示 → 复盘/保存 |
| `/practice/records` | 我的练习记录（登录）/游客本地记录 |
| `/systems`、`/systems/[slug]` | 体系列表（公开 + 预置）、只读详情（规则森林可视化 + 复制按钮） |
| `/systems/[id]/edit` | 可视化体系编辑器（所有者/管理员） |
| `/resources` | 资料索引（分类外部链接） |
| 后台「体系管理」「站点设置」 | 管理员编辑预置体系、练习场登录开关与访问白名单（见 `05-release.md` §1） |

> 练习场相关页面（`/practice`、`/practice/records`、`/systems*` 编辑与浏览）都受 `05-release.md` §1 访问控制约束；未授权用户访问时返回 403 页面（不泄露内容）。

| API | 鉴权 | 说明 |
| --- | --- | --- |
| `GET/POST /api/practice/sessions`、`PATCH/DELETE /api/practice/sessions/[id]` | 登录（开关/写操作校验） | 练习记录读写；游客不走服务端 |
| `POST /api/practice/sessions/[id]/save-board` | 登录 + active | 保存为牌局并回填 `saved_board_id` |
| `POST /api/practice/advice` | 登录 + 白名单 + LLM 开关 + AI 额度 | **可选**：解释润色 / 建议 / 自然语言发牌 / 体系草稿；关闭或失败时返回降级结果 |
| `GET /api/systems`、`GET /api/systems/[slug]` | 公开读（私有需所有者/管理员） | 体系列表与详情 |
| `POST/PATCH/DELETE /api/systems` | 登录 + 所有者 | 体系创建（含复制）/更新/删除；public 切换 |
| `/api/admin/systems` | 管理员 | 预置体系编辑/下架公开体系 |
| `/api/admin/practice-access`（或并入站点设置接口） | 管理员 | 读取/更新练习场访问策略（`practice_access`）与 LLM 开关 |
| `/api/settings/practice`（或页面服务端注入） | 公开读 | 登录开关 / 访问状态（只返回是否可用的结果，不返回白名单名单） |

### 2.10 资料索引

- 路径 `/resources`，静态数据（如 `src/data/resources.ts`）+ 分类浏览：入门与规则 / 叫牌体系 / 约定叫 / 做庄 / 防守 / 工具与复盘 / 赛事与牌例 / 社区视频等（分类实现时定稿）。
- 每条：标题、来源站点、说明、分类、外链；仅外部链接索引，不抓取正文。
- 首批候选由助手整理一份清单交用户筛选后入库。
- 导航新增「资料」入口。


## 3. 领域包拆分与可迁移边界（D25）

核心能力不做成 hayato 页面里的函数、也不做成单个大包，而是**每个核心模块一个独立的 npm workspace 包**（`packages/bridge-*`，包名 `@hayato/bridge-*`）。hayato 应用通过包名导入，只做薄适配。

**包清单**（按「能力域」分，不按小工具分；依赖只能指向表中更底层，且无环）

| workspace 包 | 是什么（一句话） | 阶段 | 依赖 |
| --- | --- | --- | --- |
| `@hayato/bridge-core` | **基础领域模型与规则**：牌张/花色/座位/局况/手牌/牌局、PBN 手牌、叫品与合法叫牌、定约推导、复式计分与 IMP、`Rng` 端口 | 1 | — |
| `@hayato/bridge-constraints` | **手牌约束语言**：HCP/长度/牌型/指定牌/逻辑/引用、Shape 代数、evaluator 注册表、求值/软分/描述/取反 | 1 | core |
| `@hayato/bridge-deal` | **按约束发牌**：DealSpec、predeal、拒绝采样、seed、尝试上限、不可满足诊断、SmartStack、脚本钩子接口 | 1 | core, constraints |
| `@hayato/bridge-system` | **叫牌体系的表达与校验**：规则森林/共享子树、stateKey、when/requires、shows/denies/establishes/alert 模型、YAML/JSON、模板展开、`validateSystem` 结构校验 | 1 | core, constraints |
| `@hayato/bridge-engine` | **叫牌决策引擎**：规则匹配、软拟合、候选/排除/推理链、派生 denies、约束上下文、fallback、模拟仲裁、`AuctionSession`（增量/撤销/重放）、`chooseBid`/`explainBid` | 1 | core, constraints, system |
| `@hayato/bridge-solver` | **双明手求解适配**：`DdsSolver` 接口 + bridge-dds 适配（Node / 浏览器 Worker 协议）、缓存键 | 1 | core |
| `@hayato/bridge-advice` | **LLM 可选增强层**：`Advisor` 接口、prompt 构造、结构化输出校验（不发网络请求） | 2 | core, system, engine |
| `@hayato/bridge-analysis` | **体系质量分析**：规则冲突/覆盖缺口/不可达 + 反例手牌（**集成 Z3 精确求解** + 采样兜底），供编辑器与 CLI 使用 | 3 | core, constraints, system, `z3-solver@5.5.0` |
| `@hayato/bridge-play` | **打牌与演练**：合法出牌、牌墩与结果、play-line 解析与校验 | 后续 | core, solver |
| `@hayato/bridge-bench`（CLI 工具，非 lib） | 黄金集执行、语料门禁、`bench:bridgebidder` / `bench:redeal`、调参 CLI | 1 起 | 全部 |

**粒度理由**：基础类型/叫牌/计分单独拆三层（原 cards/auction/scoring）太碎、处处互相引用，合为 `bridge-core`；「体系模型」和「决策引擎」分开（编辑器、校验、分析只需要 `bridge-system`，不必带着引擎）；「求解器适配」与「打牌」分开（前者是对外部 wasm 的薄适配，后者是规则逻辑）；`advice/analysis/play` 是可选或后续能力，不塞进阶段 1 的 6 个包。阶段 1 只建前 6 个。

**依赖方向**

```mermaid
flowchart LR
  core["bridge-core"]
  constraints["bridge-constraints"] --> core
  deal["bridge-deal"] --> core
  deal --> constraints
  system["bridge-system"] --> core
  system --> constraints
  engine["bridge-engine"] --> core
  engine --> constraints
  engine --> system
  solver["bridge-solver"] --> core
  advice["bridge-advice"] --> core
  advice --> system
  advice --> engine
  analysis["bridge-analysis"] --> core
  analysis --> constraints
  analysis --> system
  play["bridge-play"] --> core
  play --> solver
  APP["hayato 应用：页面 / API / SQLite / IndexedDB / Worker"] --> engine
  APP --> deal
  APP --> solver
  APP --> system
```

engine 不依赖 solver / advice / analysis：仲裁用的 solver、LLM advisor、分析器都由调用方注入接口，整个依赖图无环。

**硬性边界**

- 每个包独立 `package.json`、`tsconfig.json`、Vitest 测试、README；根 `package.json` 加 `workspaces: ["packages/*"]` 与 `workspace:typecheck` / `workspace:test` 脚本；Next 侧在 `next.config.ts` 用 `transpilePackages` 引入这些 TS 源码包。
- 包内**禁止**依赖 Next.js / React / DOM / Node 专属 API / SQLite / IndexedDB / 站点 `@/*` 别名；只允许纯 TS 与极少数可移植依赖（zod）。仓库加导入扫描单测守边界。
- 随机数、存储、DDS 求解、时钟、LLM 全部由调用方注入接口（`Rng`、`Solver`、`Advisor`、`Clock`）；浏览器 / Node CLI / 服务端共用同一份逻辑。
- 迁移：现有 `src/lib/core/` 中与领域无关的模块（`cards`、`auction`、`scoring`、PBN 手牌部分）在阶段 1 逐步迁入对应包，hayato 侧改为 import 包；`board`、`play-line`、`tags` 等站点模型留在 `src/lib/core` 或后续再抽。
- 对外同时提供与 BridgeBidder 等价的两个操作 `chooseBid` / `explainBid`，以及 CLI（校验、门禁、基准）。
- 实现级细节（类型定义、接口签名、算法、测试点）不在本文展开，见同目录 `03-detailed/` 下各包文档；本文只保留包边界、阶段与决策。


## 4. 开源对标：BridgeBidder 真实剖析与对齐、超越计划

> 2026-12-31 更正：上一版把 `bridgebidder.com`（商业 AI 陪练站）当成对标对象，是错的。本节对标的是用户给的开源项目 **[eyalbenzvi/BridgeBidder](https://github.com/eyalbenzvi/BridgeBidder)**（Python，库 + CLI，无 GUI；默认分支 `claude/bridge-bidding-engine-sjzvwk`）。

### 4.1 它到底是什么、怎么做

| 维度 | BridgeBidder 的做法 |
| --- | --- |
| 定位 | 2/1 GF **单一体系**的叫牌引擎库 + CLI：`choose_bid` / `explain_bid`；无 UI、无用户体系、无编辑器 |
| 体系表示 | YAML 知识库（约 140 个 contexts）；`pattern` 模式（`1(H|S) - P - ?`、`bid<2H`、`...` 前缀）、`expand` 模板展开、`priority`、`requires`（手牌约束）、`when`（叫牌事实）、`establishes`、`alertable`、`convention` |
| 负向推断 | **自动派生**：同上下文内、被跳过的更高优先级规则取反，带 `negative_inference_weight: strong|soft`；显式 `denies` 也可写；**限定同上下文**（作者原话：跨上下文否认不可靠）；**只对使用本体系的己方**应用，对手按自然读法 + 用户提供的解释 |
| 上下文 | 每座位 `HandDescriptor`（正约束 + 负约束 + 交集 + 粗箱）；共享的 `DecisionSetup` 同时服务 choose / explain / sampler replay / rollout（“同一路径就是一致性不变量”） |
| 决策管线 | 候选（规则 + 通用 fallback）→ 软拟合（1 HCP 差≈0.8、1 张长度差≈0.35）→ 快路径（fit≥0.9 或混合分领先 ≥0.25 直接赢）→ 否则取 2–4 个候选做**发牌模拟 + 双明手仲裁**（IMP 比较、显著性门槛） |
| 采样 | 固定自己手牌、发其余 39 张；**搭档叫品用确定性引擎重放精确复现**（自动强制所有负向推断）；对手按描述符约束；wall-clock 预算 + 降级标记 |
| 无规则处理 | 代码里的 fallback 层永不缺候选；标 `is_undiscussed_fallback` |
| 测试 | 612 个 pytest；179 个数据驱动回归场景（YAML）；**语料门禁**（120 副固定种子：par 损失 ≤7.5、未讨论 ≤0.60/副、错叫率 ≤0.030，上限只收紧）；不变量（重放、self-play 必终止、GF 不 pass 出局）；500 副随机自对弈 property；22 个冻结解释快照；性能预算 |
| 迭代验证 | 与 BEN（神经网络叫牌模型）在 1000–10000 副上做配对比较、盲审 6 轮：从 -1.30 收到约 -0.65 IMP/board；公开记录失败尝试与回滚 |

它自己踩过、写在 DECISIONS 里的坑（对我们最有价值的部分）：
- **DSL 覆盖规则是设计的一部分**：两个 context 都能宣称同一叫品时，谁解释它必须确定；否则“4C 扣叫”会输给“加叫梅花”。
- **座位/局况/是否 pass 过是 `when` 条件，不是 pattern token**；pattern 剥离前导 Pass。
- **可数量的门槛要锐化**（将牌张数、LOTT）：软边界让 7 张“配合”以 0.8 分越过 8 张门槛。
- **fallback 绝不能发明约定叫**（没有扣叫 fallback）；不该叫的牌宁可 pass，也不编一个含义。
- **DD par 不是优化目标**；与神经网络对比也不能把后者当真值（“BEN is not a truth source”）。
- **模拟仲裁实测**：只有 3.1% 决策进入仲裁，约 1/3 被推翻；收益 +0.82±1.24 IMP/被推翻决策，统计上不显著 → 说明“复杂仲裁”要限定触发与预算、不宜作为主路径（我们按 D35 作为第 3 层做，并加可解释输出）。
- **完整性口径**：它明确 scope out 了一批约定叫（无 Drury、无 Smolen、无 Michaels/Unusual NT 等），并把无后续的 fallback 明确标为 `undiscussed`。

### 4.2 目标：比它更好（2026-12-31 用户明确要求）

**功能上必须是超集（`02-architecture.md` §4.4 逐项），质量上必须用数据证明优于它（D34 / `04-testing.md` §1 H）**。不再把“超过它”当作可选项，也不靠口头——按阶段证明：

- 阶段 1：引擎内核对齐（模板/pattern、when/requires、派生 denies、软拟合、快速路径、fallback、evaluator、choose/explain 同源），2/1GF 黄金集 + 语料门禁过。
- 阶段 2：模拟仲裁 + 一致性采样 + DD + IMP 入列；`bench:bridgebidder` 同牌集配对比较**不劣于其公开基线**；`bench:redeal` 发牌分布对齐。
- 阶段 3：`bench:bridgebidder` 配对**显著优于**其公开基线（D34 数值），编辑器/多体系/分析能力全量上线。

为什么“能更好”：
- 架构上：硬匹配确定性 + 派生 denies 可审阅 + 候选排除链 + 结构化冲突/覆盖分析（反例手牌）+ 统一约束求值器（发牌/推理/校验同一套）——它没有，减少“debug 只能靠回放和肉眼”的成本。
- 流程上：逐功能门禁 + 属性/变异/模糊测试 + 与它的同牌对拍 + 与 redeal 的分布对拍，更早更准发现回归。
- 差距要时间：它的质量来自 6 轮盲审/万副对拍的数据积累；我们的超越靠自建 1000+ 副语料 + 对照它的测试场景 + 用户对拍持续迭代。**门槛通过前不对外宣称“更好”。**

**工程与产品能力：可以，而且应该做成它的超集。**

| 能力 | BridgeBidder | 我们（可验证的更好） | 怎么证明 |
| --- | --- | --- | --- |
| 决策可审计 | `explain_bid` 有 shows/denies；无候选排除链路、无 UI | 唯一叫品 + 命中规则 + shows/denies + **候选排除原因** + 逐步推理链，界面上可回放 | 黄金集逐字段断言 + 推理链快照 + E2E |
| 体系可维护 | YAML 手写 + pytest + 人工“写规则再回放”找洞 | 可视化编辑 + 结构/冲突/覆盖/gap 分析，**直接给反例手牌**（采样 + Z3 精确分析） | 静态分析单测 + 反例断言 |
| 多体系 | 只有一套 2/1GF | 2/1GF + 简单精确 + 用户体系（复制/公开/私有/版本快照） | 两套体系黄金集 + 权限 E2E |
| 未覆盖处理 | 静默进 fallback（标记 undiscussed） | 编辑期/黄金集要求未命中=0；运行期 no-match 显式提示；用户未定义叫品标 undiscussed，不伪装 | no-match 用例 + 门禁计数 |
| 约束语义 | 软拟合 + 可插拔 evaluator | 硬匹配 → 软拟合 → 仲裁三层 + 可插拔 evaluator；硬匹配冲突报错；同一约束求值器供发牌/推理/校验三用 | 约束单测 + 差分测试 |
| 跨平台 | Python + CLI | TS 领域包，浏览器离线运行，零 LLM 成本；LLM 仅为可选增强 | 包边界测试 + 离线 E2E |

### 4.3 吸收方式与边界（结论）

**吸收（D33）**：
- `when`（叫牌事实/硬门槛）与 `requires`（手牌约束）分离——这是我们 DSL 的重要修正，避免“用软特征表达结构性规则”。
- 负向推断的**作用范围**：同上下文、仅己方体系、`when` 未成立不派生、对手按自然读法 + 用户解释覆盖。
- **派生 denies** 作为默认来源（而不是全靠手写），带权重、可审阅、可提升为显式；显式 `denies` 保留用于约定叫隐含否认。
- `establishes`（forcing / game_force / agreed_suit / asking）驱动逼叫纪律与问叫生命周期。
- 同叫品多规则 `anyOf` 合并描述符，最高优先级为“主解读”。
- fallback/未讨论叫品**显式标记**，且**不发明约定叫**；运行期 no-match 显式暴露（我们比它更严格）。
- 测试：语料门禁、不变量、冻结快照、配对统计、失败记录文化。

**全部按“它有的我们也要有”吸收，但按自己的分层落地（D33 / D35）**：
- 软拟合、模拟仲裁**都做**，作为第 2、3 层（硬匹配 → 软拟合 → 仲裁），不改变硬匹配的确定性与冲突报错；其“仲裁只影响 3.1% 决策”的实测用于限定触发条件与预算（2–4 候选、时间预算、降级标记、显著性门槛），而不是取消；我们额外加可解释的 `arbitration` 输出。
- 用外部神经网络（BEN）的“一致率”不做优化目标（它不是真值）；只作为后续可选的疑点来源，不接入决策。
- 单一体系、Python 实现、无 GUI 的产品形态不照搬。

### 4.4 能力对照矩阵（它有的我们必须有）

| BridgeBidder 能力 | 我们 | 阶段 | 验收 / 更强在哪 |
| --- | --- | --- | --- |
| YAML 知识库、模板展开（expand/expand_pairs/$VAR/$oM） | 规则森林 YAML + 同款展开 | 1 | 黄金集；另加共享子树 + 参数绑定 |
| `pattern` 匹配（前导 Pass 剥离、特异性） | 同 | 1 | 冲突报错 + stateKey 重叠检测 |
| `when`（事实/硬门槛）与 `requires`（手牌）分离 | 同 | 1 | 单测：结构性规则不因软分误触发 |
| 显式 `denies` + 自动派生 denies + 作用域（同上下文、仅己方） | 同 + 派生可审阅/可提升为显式/可关闭 + `when` 未成立不派生 | 1 | 推理链快照断言；显式与派生一致性校验 |
| `HandDescriptor`、约束交集、描述/箱 | 同 + 约束 `describe` 投影 | 1 | 约束单测 + 描述快照 |
| 可插拔 `evaluator`（hcp/total_points/rule_of_20/ltc/stoppers…） | 同（注册表 + DSL `evals`） | 1 | 扩展注册测试 |
| 软拟合（sigmoid、否定锐化、可数阈值锐化） | 同 | 1 | 边界样本单测 |
| 快速路径阈值（fit ≥ 0.9 / margin < 0.25） | 同 | 1 | 决策测试 |
| 模拟仲裁（2–4 候选、抽样、DD、IMP、显著性、平局偏好） | 同 + 可解释输出 | 2 | 仲裁单测 + 复盘展示 |
| auction-consistent sampling（搭档重放、对手描述符、预算、降级） | 同 | 2 | 采样分布测试 |
| fallback 层（永不缺候选、不发明约定叫） | 同 + 门禁强制计数 | 1 | 语料门禁 |
| DDS 适配（可换、缺则降级） | `SolverAdapter`（浏览器 `bridge-dds` / CLI） | 2 | 协议测试 + 降级测试 |
| 复式计分 + IMP | `scoring.ts` | 2 | 计分单测 |
| `choose` 与 `explain` 同源 | 同 | 1 | 不变量测试 |
| 配置开关（`nt_with_5m`、`forcing_nt`、`two_over_one_suit_length`） | 同 + 本局覆盖 | 1 | 配置测试 |
| 自对弈、重放、性能预算 | 同 + 属性/变异/模糊 | 1–2 | `04-testing.md` §1 I |
| 语料门禁（120 副：par/undiscussed/错叫率，只收紧） | 同但更严（undiscussed 目标 0） | 2 | `bench` + 门禁 |
| 179 回归场景 / 盲审语料 | **不直接拷贝（无 license）**：对照清单重写等价用例；本地可选跑对方作对照 | 2 | `04-testing.md` §1 H |
| 冻结解释快照 | 全字段 `CallDecision` 快照 | 1 | snapshot diff |
| CLI / 批处理 | `bridge-bench` CLI + Web UI | 1 | CLI 测试 + E2E |
| **超越项（它没有）** | 可视化编辑器、多体系/用户体系、冲突/覆盖反例分析（采样 + Z3）、候选排除推理链、显式 `undiscussed`、共享子树 + stateKey、LLM 可选层、浏览器离线、统一约束求值器、发牌 ≥ redeal（`02-architecture.md` §2.1.1） | 1–3 | 对应章节验收 |

> **测试集能不能用**：可以先做“行为对照”，不能直接拷贝文件（无 LICENSE）；见 `04-testing.md` §1 H。**redeal 对照**：同约束分布/加速/DD 过滤对比，见 `02-architecture.md` §2.1.1 与 `04-testing.md` §1 H。

**完整体系的口径（D31）**：
“完整”指**预置体系自己声明的一份规则清单**（约定叫、竞争、满贯等，按阶段 1 在 feature 文档固化）在**所有可达情境**都有规则、黄金集覆盖、未命中=0；清单之外视为 `undiscussed` 并显式标记。**不承诺**覆盖所有约定叫（BridgeBidder 也明确 scope out 了一批），避免范围失控。清单本身由用户逐项确认。


## 5. LLM 可选接入层（D30）

**定位**：LLM 是规则引擎之上的**可选增强**，不是替代、不是权威。默认关闭（站点级 `practice_llm_enabled`，默认 `'0'`；用户可在练习设置里关闭）。**关闭 LLM 时所有核心功能必须完整可用**。

**为什么基于规则引擎效果更好**：LLM 拿到的是结构化上下文（命中规则、shows/denies、候选与排除原因、体系 config、发牌约束），而不是一段自然语言描述，因而更不容易编造约定叫；它的输出只在“建议/文字”层面，不污染规则判定。

**注入点（明确边界）**

| 注入点 | 输入 | 输出 | 是否改变最终决策 |
| --- | --- | --- | --- |
| 解释润色 | 规则命中 + shows/denies + 推理链 | 面向初学者的自然语言解释 | 否（只读展示） |
| no-match / 冲突诊断 | 体系清单 + 当前状态 + 候选排除 | “可能缺哪类规则 / 哪两条冲突” | 否（建议，不写回） |
| 边界牌候选排序 | 候选集 + near-miss 差值 + 约束摘要 | 排序建议 + 理由 | 仅当用户点选“采纳”才成为一次用户叫牌（`source: llm`） |
| 自然语言发牌 | 用户一句话 | `DealSpec` 草稿 → `parseDealSpec` 校验 | 用户确认后走规则发牌器 |
| 自然语言描述体系 | 用户描述 | 规则草稿（YAML/JSON patch）→ `validateSystem` | 必须通过校验并由用户保存 |
| 复盘问答 | 牌 + 叫牌 + 推理链 | 教学式解释 | 否 |

**明确不做**：不让 LLM 写/改 shows、denies、约束上下文；不让 LLM 的判定进黄金集预期；不做默认自动代叫；不在请求里发送用户未授权的内容。

**接口（领域包纯接口，网络适配留在 hayato）**

```ts
export interface Advisor {
  id: string;                                   // e.g. 'openai-compatible'
  suggestBid(req: AdviceRequest): Promise<BidAdvice | null>;   // null = 降级
  explain(req: ExplainRequest): Promise<string | null>;
  parseDealSpec(text: string): Promise<DealSpecDraft | null>;
  draftRules(text: string): Promise<SystemPatchDraft | null>;
}
```

- `AdviceRequest` 含：`auction`、`seat`、`hand`（必要时可脱敏为约束摘要，默认给牌）、`ruleHits`、`candidates`、`shows/denies`、`systemConfig`、`conventions`；不含用户身份信息。
- 超时（3–8s）、失败、配额耗尽、站点关闭 → 返回 `null`，界面提示“可选建议不可用”，规则链路照常。
- 输出加 `source: 'llm'`、`model`、`promptVersion`；落库在 `practice_sessions.llm_json`；**回放以落库为准，不重新调用**。
- 成本：复用现有 AI 额度/限流体系（ADR-0005），练习场独立计入并可单独配额；匿名禁用。
- 结果只给“建议 + 理由”，用户点了才生效；不影响引擎上下文，除非用户明确“按此叫牌”（此时记为一次用户选择）。

**实例：建议接口**

```json
// POST /api/practice/advice  { "kind": "suggestBid", "sessionId": "..." }
{
  "kind": "suggestBid",
  "source": "llm",
  "model": "…",
  "suggestion": { "call": "4S", "confidence": "medium" },
  "reason": "同伴有 5 张黑桃开叫，你在 2♠ 后持 4 张支持且 12 点，成局有配合点力依据；规则引擎首选 3♠，价值接近。",
  "ruleContextUsed": { "hits": ["r_1s_2s"], "nearMiss": ["r_3s_inv"] }
}
```


## 6. 复用现有能力

- 叫牌合法性/结束判定：`lib/core/auction.ts`；牌与座位：`cards.ts`；类型：`types.ts`。
- 双明手：`lib/client/dd-client.ts`、`workers/dd.worker.ts`、`components/board/dd-panel.tsx`、`assumed-contract.ts`。
- 牌局存储与权限：`lib/server/boards.ts`、`queries.ts`、`access.ts`、个人牌集逻辑；标签 `tags/board_tags`。
- 设置：`settings` 表与 `getSetting/setSetting`；认证/用户：`auth.ts`、`users.ts`；AI 额度：现有配额模块。
- 本地存储：`lib/client/local-store.ts`（IndexedDB `hayato-local`，新增 store）。

