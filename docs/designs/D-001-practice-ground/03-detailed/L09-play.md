---
id: PD-L09
title: 练习场详细设计 L09 — 打牌与演练（@hayato/bridge-play，后续阶段）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L09 打牌与演练（`@hayato/bridge-play`，后续阶段）

> 上位：`../02-architecture.md` §2.5、`../01-requirements.md`（阶段 4 后续项：打牌与完整复盘），`../04-testing.md` §1。**阶段 1–3 不实现本包**；这里先把领域模型、合法性与 AI 出牌的问题边界写清，避免打牌阶段再改叫牌侧数据模型。实现前另立设计迭代并回填本文。

## 1. 目标与边界

- 目标（后续阶段）：有敌手练习完成叫牌后，用户可选择**打牌**（自己坐 `userSeat`，其余三家由 `PlayAgent` 代打）；打完给出**实际墩数 + 结果 + 双明手对照 + 复盘**；「保存为牌局」时把 Play 段写入 PBN。
- 非目标（阶段 1–3）：叫牌阶段不实现任何出牌逻辑；第一版叫牌结束只提示“是否看双明手”（D1）。
- 明确不做的事：**不用全局双明手最优出牌冒充 AI 对手**——那等于对手偷看四家牌，练习失真。双明手只用于“明手/复盘/结果对照”，不用于隐藏信息的实时决策。

## 2. 领域模型

```ts
export interface Trick {
  leader: Seat;
  cards: Partial<Record<Seat, Card>>;   // 按出牌顺序填充
  winner?: Seat;
}

export interface PlayState {
  deal: Deal;
  contract: Contract;                  // declarer + 将牌 + 定约阶数
  /** 当前该谁出牌 */
  turn: Seat;
  /** 首攻者 = 庄家左手（nextSeat(declarer, 1)） */
  openingLeader: Seat;
  currentTrick: Trick;
  completedTricks: Trick[];
  /** 当前已打出的牌（按顺序） */
  play: Array<{ seat: Seat; card: Card }>;
  tricksWon: Record<Side, number>;     // 庄家方 / 防守方
  /** 明手（dummy）座位：庄家搭档；明手牌在首攻后摊明（阶段 1 由界面上直接展示） */
  dummy: Seat;
}

export function createPlayState(deal: Deal, contract: Contract): PlayState;
export function legalPlays(state: PlayState): Card[];            // 必须跟花色；无该花色可任意（含将牌）
export function applyPlay(state: PlayState, seat: Seat, card: Card): PlayState; // 纯函数；非法抛 IllegalPlayError
export function trickWinner(trick: Trick, trump: Denom): Seat | null;           // 未打满 4 张返回 null
export function isPlayComplete(state: PlayState): boolean;       // 13 墩打完
export function declarerTricks(state: PlayState): number;        // 庄家方墩数（= sideOf(declarer) 的 tricksWon）
```

- 出牌顺序：顺时针（与叫牌同序）；赢墩者下墩首攻。
- **将牌**：`contract.denom !== "NT"` 时该花色为将牌；`trickWinner` 规则：先按首攻花色比大小，若出现将牌则将牌压过首攻花色；无将只比首攻花色。
- `dummy`：庄家搭档；阶段 1 的出牌交互里明手牌由用户控制或由 AI 代打（见 §3 的 `dummyAgent` 选项）——**由用户决定**，默认由用户同时操作用户与明手（更像真实单桌）；AI 只代打两个对手。该默认值在实现前需用户确认（§6）。
- 输入合法性：`applyPlay` 校验 `seat === state.turn`、牌在手中且未打出、且属于 `legalPlays(state)`；否则 `IllegalPlayError { code: "NOT_TURN" | "CARD_NOT_IN_HAND" | "MUST_FOLLOW_SUIT" | "PLAY_COMPLETE" }`。

## 3. 出牌代理 `PlayAgent`

```ts
export interface PlayAgentContext {
  /** 仅含该座位**已知**信息：自己的牌 + 明手（若已摊明）+ 已打出的牌 + 叫牌过程与约束上下文（L05） */
  knowledge: ConstraintContext;
  auction: readonly Call[];
  dealer: Seat;
  vulnerability: Vulnerability;
  rng: Rng;                 // 带种子的确定性随机（采样用）
  solver?: SolverPort;      // PIMC 用
  budgetMs?: number;        // 默认 800ms
  clock?: Clock;
}
export interface PlayAgent {
  id: string;
  chooseCard(state: PlayState, seat: Seat, ctx: PlayAgentContext): Promise<Card> | Card;
}
```

- **信息边界（硬约束，测试锁定）**：`PlayAgent` 的入参**不包含**其他未摊明座位的手牌；`state.deal` 在引擎内部用于保证一致性，但 `chooseCard` 的实现只能通过 `ownHand + dummy + played + knowledge` 获取牌情。为防“偷看”，实现层把 `deal` 中该座位未知的手牌在传入 agent 前替换为 `null`/脱敏结构（`AgentView`），而不是靠约定。
- **实现一：`createHeuristicAgent()`**（阶段 1 可用）
  - 跟牌：能跟则跟；若当前墩对手领先且能用**最小可赢牌**赢墩 → 赢；若搭档已赢墩 → 出最小牌；否则出最小牌。
  - 无该花色：对手领先且将牌可赢 → 将吃（最小将牌）；否则垫最小牌（简化：不实现信号/垫牌约定）。
  - 首攻：优先搭档叫过的花色；其次自己长套顶张/连张；否则最长套最小牌。确定性、无随机。
  - 适配 `bridge-advice`? 不，纯规则。
- **实现二：`createSamplingDdAgent()`**（后续，PIMC / 采样双明手）
  - 用 `bridge-deal.createSampler` + `ConstraintContext`（叫牌推理）采样对手可能手牌 N 副（保持已知牌固定）；对每个候选牌，用 `bridge-solver`（后续增补的 `nextCardScores` / DDS `SolveBoard`）评估该牌在每副采样牌上的结果（或简化：只算整副牌 DD 结果下该座位可赢墩的期望），取期望最优。
  - 预算 `budgetMs`（默认 800ms）；超时或 solver 不可用 → 退回 `HeuristicAgent` 并在复盘标注 `degraded`；种子来自会话 `seed` 派生，回放一致。
  - 明确这是近似策略（不是完美信息），且**不进入黄金集叫牌测试**。

## 4. play-line 解析与校验

现有 `src/lib/core/play-line.ts` 解析 PBN Play 段（`SA. H2. ...`）；迁入本包（或 `bridge-core` 子导出）保持行为，另加合法性校验：

```ts
export interface ParsedPlayLine { cards: Card[]; errors: string[] }
export function parsePlayLine(text: string): ParsedPlayLine;
export function validatePlaySequence(initial: PlayState, cards: readonly Card[]):
  { ok: boolean; index?: number; seat?: Seat; reason?: string };  // 逐张 applyPlay，首个非法位置
export function applyPlaySequence(initial: PlayState, cards: readonly Card[]): PlayState; // 非法抛 IllegalPlayError
```

- 与 `AuctionCall` 的 PBN 文本解析一样，Play 段里的 `=` 注释/`!?` 后缀等**展示性标记留在站点 PBN 层**；本包只处理牌张序列与合法性。
- 往返：`PlayState → PBN Play 段` 的序列化在站点 `pbn.ts`；测试保证“导入 Play → 复现相同每墩结果”。

## 5. 与练习台、记录的衔接（预留字段）

- 流程：`AuctionEnd` 后展示「是否查看双明手」（D1）与（后续）「是否开始打牌」→ 打牌阶段（用户 + 明手可操作，对手由 agent 代打）→ 打完展示：实际墩数/得分、双明手对照、推理链与打牌回放。
- 数据：`practice_sessions.status` 增 `"played"`（P01 已预留），`play_json` 存 `{ play: {seat, card}[], decisions?: ..., degraded?: boolean }`；`saved_board_id` 保存牌局时写入 PBN 的 `Play` 段与 `Result`。
- 引擎无依赖：`bridge-play` 只依赖 `bridge-core`（+ 运行期注入 `solver/agent` 接口），不反向改叫牌引擎。

## 6. 测试设计（实现阶段落实）

| 类别 | 内容 |
| --- | --- |
| 合法性 | `legalPlays` 跟花色；无该花色全手均可；`NOT_TURN`/`CARD_NOT_IN_HAND`/`PLAY_COMPLETE`；`applyPlay` 纯函数不改入参 |
| 赢墩 | 将牌压过首攻、无将只比首攻花色、跟牌大小、四家顺序无关；13 墩枚举已知牌例 |
| 序列 | `parsePlayLine` 往返、`validatePlaySequence` 定位首个非法；与 DDS 结果一致的已知牌例（冻结夹具） |
| Agent | `HeuristicAgent`：典型局面快照（跟牌/赢墩/垫牌/将吃/首攻各至少 1 例）；**信息边界测试**（agent 入参不含未摊明手牌，构造“偷看会选不同牌”的用例证明 agent 看不到）；确定性；PIMC：同 seed 可复现、预算超时降级、无 solver 降级 |
| 性能 | 单次出牌决策（启发式）< 1ms；PIMC 受 `budgetMs` 限制 |

## 7. 未决与假设

- **明手由谁操作**：默认用户同时操作用户与明手（符合单桌练习直觉），AI 仅代打两个对手；需用户确认。
- **对手难度**：阶段 1 不做难度分级（沿用 D-001 对敌手叫牌的结论）；打牌阶段是否需要“防守配合”启发式（信号/垫牌）后续再定。
- 双明手对照：打牌结束后用实际出牌结果与 DD 理论结果对比展示，不参与产生出牌决策。
- 打牌阶段涉及 `play_json` 的实际字段与 `bridge-solver` 增补接口（nextCardScores），在打牌阶段设计迭代时定稿并回写本文。
