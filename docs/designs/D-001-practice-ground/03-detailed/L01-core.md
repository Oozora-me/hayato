---
id: PD-L01
title: 练习场详细设计 L01 — 基础领域模型（@hayato/bridge-core）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L01 基础领域模型（`@hayato/bridge-core`）

> 上位：`../02-architecture.md` §2.1–2.3、§3，`../04-testing.md` §1。本包是所有其它 `@hayato/bridge-*` 包的地基：牌张、座位、手牌、叫品、定约、计分、可复现随机源。**零依赖**（不依赖任何其它包，不依赖 DOM/Node/Next）。

## 1. 职责与非职责

- 职责：基础类型与不变量；牌张/座位/手牌工具；PBN 手牌与 Deal 串的解析/输出；叫品与合法叫牌判定；定约推导；复式计分与 IMP；`Rng` 端口与确定性实现。
- 非职责：约束（`bridge-constraints`）、发牌（`bridge-deal`）、体系/引擎（`bridge-system` / `bridge-engine`）、DDS（`bridge-solver`）、站点展示文案（UI 符号表、中文标签留在 hayato `src/lib/core/labels.ts`）。

## 2. 类型与不变量

```ts
export type Seat = "N" | "E" | "S" | "W";
export type Suit = "S" | "H" | "D" | "C";
export type Denom = Suit | "NT";
export type Rank = "A" | "K" | "Q" | "J" | "T" | "9" | "8" | "7" | "6" | "5" | "4" | "3" | "2";
export type Side = "NS" | "EW";

/** 牌张编码：花色在前（PBN 风格），如 "SA"、"HT"、"D9" */
export type Card = `${Suit}${Rank}`;

/** 局况取值与 PBN / 数据库 / DDS 既有约定一致 */
export type Vulnerability = "None" | "NS" | "EW" | "All";

/** 一手牌：每花色按大到小排列（不变量由 normalizeHand / parseHand 保证） */
export type Hand = Record<Suit, Rank[]>;
/** 一副四手牌 */
export type Deal = Record<Seat, Hand>;

export interface Rng {
  /** [0, 1) 均匀随机 */
  next(): number;
  /** 派生独立子流（不推进父流） */
  fork(label: string): Rng;
}
export function createRng(seed: number | string): Rng;
```

**不变量**

| 对象 | 不变量 | 强制点 |
| --- | --- | --- |
| `Card` | 4 花色 × 13 点数，`Suit` 在前、`Rank` 在后（`"S10"` 非法，10 写作 `"ST"`） | `parseCard` / `makeCard` |
| `Hand` | 每花色 `Rank` 不重复、降序；张数 0..13 | `normalizeHand` |
| `Deal`（完整） | 52 张各出现一次、每家 13 张 | `validateDeal`（`isCompleteDeal`） |
| `Vulnerability` | 仅 `"None" | "NS" | "EW" | "All"` | 类型 + zod |
| 无 `Math.random` / `Date.now` / `performance.now` | 包内禁止（导入扫描 + lint） | 边界测试 |

> 与 `00-packages.md` 早期草稿的差异：牌张编码定为**花色在前**（与 PBN、现有仓库一致，迁移零转换）；`Vulnerability` 定为 `"None" | "NS" | "EW" | "All"`（与 PBN / `boards` 表 / DDS 枚举一致）；`shapeOf` 返回现有展示格式 `"5-3-3-2"`，另提供 `suitLengths` 返回元组。两处已同步回 `00-packages.md`。

## 3. 牌张与座位工具

```ts
export const SEATS: readonly Seat[];   // N,E,S,W（顺时针）
export const SUITS: readonly Suit[];   // S,H,D,C
export const DENOMS: readonly Denom[]; // C,D,H,S,NT（叫品升序）
export const RANKS: readonly Rank[];
export const HCP_VALUE: Record<Rank, number>;  // A4 K3 Q2 J1 其余 0
export const RANK_VALUE: Record<Rank, number>; // A14..2

export function nextSeat(seat: Seat, step?: number): Seat;   // 顺时针，step 可为负
export function partnerOf(seat: Seat): Seat;
export function sideOf(seat: Seat): Side;
export function seatsFrom(start: Seat): Seat[];              // 从 start 起顺时针 4 座
export function seatAtTurn(start: Seat, index: number): Seat; // 第 index 个叫牌/出牌者

export function makeCard(suit: Suit, rank: Rank): Card;
export function parseCard(raw: string): Card | null;  // 接受 SA / S10 / ST / ♠A / 10S（大小写、花色符号）
export function cardSuit(card: Card): Suit;
export function cardRank(card: Card): Rank;
export function cardLabel(card: Card): string;        // "♠A"（展示用）

export function emptyHand(): Hand;
export function emptyDeal(): Deal;
export function cloneDeal(deal: Deal): Deal;
export function fullDeck(): Card[];                   // 52 张，S..C × A..2
export function handCards(hand: Hand): Card[];        // 按 S,H,D,C 各花色降序展开
export function dealCards(deal: Deal): Card[];        // 按 N,E,S,W 展开

export function lenOf(hand: Hand, suit: Suit): number;
export function suitLengths(hand: Hand): [number, number, number, number]; // S,H,D,C
export function shapeOf(hand: Hand): string;          // 降序 "5-3-3-2"（展示/标签，沿用现有语义）
export function handHcp(hand: Hand): number;
export function handCount(hand: Hand): number;

export function hasCard(hand: Hand, card: Card): boolean;
export function addCard(hand: Hand, card: Card): boolean;    // 不可重复；成功后保持降序
export function removeCard(hand: Hand, card: Card): boolean;
export function normalizeHand(hand: Hand): Hand;             // 排序 + 去重（去重仅在解析宽松模式用）

export function validateDeal(deal: Deal): string[];          // 不完整/重复/多牌清单
export function isCompleteDeal(deal: Deal): boolean;
export function randomDeal(rng: Rng): Deal;                  // Fisher–Yates；只来自 rng
```

**实现要点**
- `parseCard` 规范输出 `makeCard(suit, rank)`；`T` 与 `10` 等价。无法解析返回 `null`（不抛）。
- `Hand` 的 `Record<Suit, Rank[]>` 永远含四个键（`emptyHand()` 生成）；函数不原地改入参（`addCard/removeCard` 返回新对象或明确文档化为“修改传入对象并返回 boolean”？**定为纯函数**：`addCard(hand, card): Hand | null`，`removeCard(hand, card): Hand | null`——与现有 `src/lib/core/cards.ts` 的原地修改不同，迁移时改调用点；L01 以纯函数为准）。
- `randomDeal`：用 `rng.next()` 做 Fisher–Yates 洗 52 张，按 N/E/S/W 各 13 张发放并排序。**不提供默认 Math.random**；站点层如需要“真随机”自行 `createRng(crypto.randomUUID())`。

## 4. 叫牌、合法性与定约

```ts
export type Call = "P" | "X" | "XX" | `${1 | 2 | 3 | 4 | 5 | 6 | 7}${"C" | "D" | "H" | "S" | "NT"}`;
export const ALL_BIDS: readonly Call[];   // 1C..7NT 共 35 个，升序（bidRank 1..35）
export const ALL_CALLS: readonly Call[];  // ALL_BIDS + X, XX, P（展示顺序用）

export interface BidValue { level: 1 | 2 | 3 | 4 | 5 | 6 | 7; denom: Denom }
export function parseBid(call: Call | string): BidValue | null;
export function bidRank(call: Call | string): number | null;       // 1C=1 … 7NT=35；非叫品 null
export function callLabel(call: Call): string;                     // "P" "X" "XX" "1♣" "3NT"
export function parseCall(raw: string): Call | null;               // 宽松：P/Pass/X/Dbl/XX/1C/1♣/3NT/3N

export interface AuctionState {
  /** 下一个应叫者 */
  turn: Seat;
  /** 当前最高叫品（无叫品为 null） */
  lastBid: Call | null;
  lastBidBy: Seat | null;
  /** 顶级叫品被 X/XX 状态 */
  doubled: 0 | 1 | 2;
  /** 已结束（三家连续 Pass / 四家 Pass） */
  ended: boolean;
}
export function auctionState(auction: readonly Call[], dealer: Seat): AuctionState;

export function legalCalls(auction: readonly Call[], seat: Seat): Call[];
  // seat 必须等于 auctionState(...).turn，否则抛 IllegalTurnError；
  // 已结束返回 []；
  // 合法规则：P 永远合法；叫品须 bidRank > 当前最高叫品；
  // X：有最高叫品、未加倍、且最后叫品来自对方；XX：最后叫品是被对方加倍的 X。
export function isLegalAuction(auction: readonly Call[], dealer: Seat): boolean;
export function isAuctionEnded(auction: readonly Call[]): boolean;

export interface Contract {
  level: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  denom: Denom;
  doubled: 0 | 1 | 2;
  declarer: Seat;
}
export function deriveContract(auction: readonly Call[], dealer: Seat): Contract | null;
export function contractLabel(contract: Contract): string;            // "4♠"、"3NTX"、"6♣XX"
export function parseContract(label: string, declarer: Seat): Contract | null;
export function contractSide(contract: Contract): Side;               // sideOf(declarer)
```

**`deriveContract` 语义**（与现有实现一致，迁移不改行为）
- 取最后一个**叫品**（非 P/X/XX）作为最终定约；其加倍状态 = 该叫品之后的 X/XX（同一叫品最多一次 X、一次 XX）。
- 庄家 = 最终定约方中**最先叫出该定约花色/无将**的座位；若该叫品是队伍首次叫该花色则该人。
- 全部 Pass → `null`；叫牌未结束但已有最高叫品 → 也可推导“当前定约”（供 UI 实时显示），是否“最终”由 `auctionState().ended` 判断；`deriveContract` 在未结束且已有叫品时同样返回当前最高定约（**文档明确：调用方用 `ended` 判断终局**）。
- `contractLabel`：花色用符号 `♠♥♦♣`，NT 用 `NT`，加倍 `X`、再加倍 `XX`（`parseContract` 反向接受 `S/H/D/C/N/NT` 与 `♠♥♦♣`）。

**错误**
```ts
export class IllegalCallError extends Error { code: "ILLEGAL_CALL" | "ILLEGAL_TURN" | "AUCTION_ENDED"; call?: string; seat?: Seat }
export class ParseError extends Error { code: "BAD_CARD" | "BAD_HAND" | "BAD_DEAL"; detail?: string }
```

## 5. 计分与 IMP

```ts
export interface ScoreInput { contract: Contract; tricks: number; vulnerability: Vulnerability }
export interface ScoreBreakdown {
  nsScore: number;          // 南北视角（正=南北得分）
  declarerScore: number;    // 庄家方视角（正=做成，负=宕）
  declarerSide: Side;
  made: boolean;
  target: number;           // level + 6
  delta: number;            // 正=超墩，负=宕墩
  parts: {
    trickScore: number;     // 基本墩分（含加倍/再加倍乘数）
    contractBonus: number;  // 成局 300/500 或 部分定约 50
    insult: number;         // X 50 / XX 100
    slamBonus: number;      // 小满贯 500/750，大满贯 1000/1500，否则 0
    overtricks: number;     // 超墩分
    undertricks: number;    // 宕分（正数，记在庄家方负分里）
  };
}
export function scoreContract(input: ScoreInput): ScoreBreakdown;
export function isSideVulnerable(vul: Vulnerability, side: Side): boolean;
export function impsForDiff(diff: number): number;      // 复式 IMP 表（0–10=0 … ≥4000=24）
export function formatScore(score: number): string;     // "+620" / "-100" / "0"
export function formatNsScore(nsScore: number): string; // "NS +620" / "EW +100"
export function resultDeltaLabel(level: number, tricks: number): string; // "=" "=+1" "-2"
```

**计分表（规则，动作为实现与测试的双重依据）**

| 项 | 规则 |
| --- | --- |
| 基本墩分 | 低花 C/D 每墩 20；高花 H/S 每墩 30；NT 首墩 40、其后每墩 30；×`doubled===1?2 : doubled===2?4 : 1` |
| 部分定约 / 成局 | `trickScore >= 100` → 成局（有局 500 / 无局 300）；否则 50 |
| 满贯 | 6 阶 有局 750 / 无局 500；7 阶 有局 1500 / 无局 1000 |
| 加倍/再加倍 | X +50，XX +100 |
| 超墩 | 未加倍：每墩按花色墩值；X：每墩有局 200 / 无局 100；XX：有局 400 / 无局 200 |
| 宕墩（未加倍） | 每墩 有局 100 / 无局 50 |
| 宕墩（加倍，XX 再翻倍） | 无局：第 1 墩 100，第 2–3 墩各 200，其后每墩 300；有局：第 1 墩 200，其后每墩 300 |
| IMP 表 | 20,50,90,130,170,220,270,320,370,430,500,600,750,900,1100,1300,1500,1750,2000,2250,2500,3000,3500,4000 依次 1..24 |

> 与现有 `src/lib/core/scoring.ts` 的差异：`ScoreInput` 由「平铺 + `declarerSide`」改为「`contract` + `tricks` + `vulnerability`」（`contract.declarer` 决定 `declarerSide`），并新增 `parts` 分项（测试与 UI 拆解用）。迁移时站点计分调用点按 L01 签名改；数值结果保持逐分一致（现有回归用例原样搬入包测试）。

## 6. Rng 与可复现

- 种子 → 状态：`hashSeed(seedString)` 用 `xmur3` 风格字符串散列得 32 位初始值；核心 `mulberry32` 步进（`Math.imul`、`>>>` 全整数运算），跨 V8/JSC 一致。`seed` 为数字时先 `String(seed)` 再散列；字符串原样使用（区分大小写、不 trim 内部空白）。
- `next()` 返回 `[0,1)`（`state / 2^32`）。
- `fork(label)`：**不推进父流**，以 `hash(seedString + "\u0000" + label)` 建新流。实际种子串需要在 `createRng` 内部保留，供 fork 派生。
- `uniformInt(rng, n)`、`shuffle(rng, arr)` 作为工具导出（Fisher–Yates），供 `bridge-deal` 使用。
- **确定性约定**：同一 `seed + 调用序列` 在任意环境产生相同序列；`fork("a").fork("b")` ≡ `fork("a\u0000b")`（测试断言）。

## 7. PBN 子集与手牌文本

```ts
export function parseHand(text: string): Hand;       // "AJ.T98.Q42.KQJ5"；"." 或 "-" 表示空花色；抛 ParseError
export function formatHand(hand: Hand): string;      // 反向，按 S.H.D.C
export interface ParsedDealPbn { deal: Deal; startSeat: Seat; errors: string[] }
export function parseDealPbn(text: string): ParsedDealPbn; // "N:AK.QJ. ..." 宽松解析（错误进 errors）
export function dealToPbn(deal: Deal, startSeat?: Seat): string; // 默认 "N:"
```

- 只处理**手牌与 Deal 串**；整副 PBN（Event/Site/Board/Auction/Play 等）留在 hayato `src/lib/core/pbn.ts`（`parsePbn`），其内部对 Deal/手牌的调用改 import 本包。
- `parseHand` 是严格模式（非法牌张、超过 13 张、重复牌 → 抛 `ParseError`）；`parseDealPbn` 是宽松模式（与现有 `parseDeal` 一致，收集 `errors`、尽力返回）。

## 8. 迁移与兼容（与现有 `src/lib/core/*` 对照）

| 现有文件 | 迁入本包 | 留在站点 | 迁移注意 |
| --- | --- | --- | --- |
| `types.ts` | `Seat/Suit/Denom/Rank/Side/Vulnerability/Hand/Deal` | `Board/AuctionCall/PlayCard/DdResult/...` | `Hands` 在站点保留 `export type Hands = Deal` 别名，改完引用后再删；`types.ts` 顶部改为 `export type { ... } from '@hayato/bridge-core'` |
| `cards.ts` | 类型 + 所有纯牌张/座位/手牌函数 + `randomDeal`/`parseCard`/`parseDealPbn`/`dealToPbn`/`validateDeal` | `SUIT_SYMBOL/SEAT_NAME/...` 展示常量与 `formatScore` 等 UI 格式化 → `labels.ts` | 更名：`countHcp→handHcp`、`handCount` 保留、`emptyHands→emptyDeal`、`parseDeal→parseDealPbn`、`addCardToHand/removeCardFromHand` 改纯函数返回 `Hand | null`；`randomDeal` 改为必须传 `Rng` |
| `auction.ts` | `Call` 类型、`parseBid/bidRank/parseCall/legalCalls/auctionState/isLegalAuction/isAuctionEnded/deriveContract/contractLabel/parseContract` | `parseCallToken`（带注释/后缀/PBN 文本）、NAG 后缀表、`auctionGridRows` 等 PBN/展示辅助 | 现有 `AuctionCall` 含 `note/suffix/nags`，站点辅助里取 `.call` 后调本包 |
| `scoring.ts` | 全部（按 L01 §5 签名） | — | `scoreDiffToImps→impsForDiff`；调用点改 `scoreContract({ contract, tricks, vulnerability })` |
| `pbn.ts` | 手牌/Deal 解析（内部改调本包） | 整副 PBN 解析器 | 不加新逻辑，仅替换内部实现 |

**迁移方式（一步到位，不留两套实现）**：建包并搬代码 + 测试 → 站点文件改为 `export { ... } from '@hayato/bridge-core'` 或直接改调用点 → 删除站点旧实现 → `typecheck + workspace:test + 站点单测 + smoke`。兼容别名只保留类型层（`Hands`），函数层不留重复实现。

## 9. 测试清单（与 `../04-testing.md` §1 A/B/I 对应）

| 类别 | 内容 |
| --- | --- |
| 类型/不变量 | `parseCard` 全写法（含 `S10`/`10S`/`♠A`/非法）；`parseHand` 严格/宽松；`dealToPbn`/`parseDealPbn` 往返（随机 200 副牌 round-trip）；`validateDeal` 覆盖重复牌/缺牌/多牌/某家 12 张 |
| 叫牌合法性 | `legalCalls` 对随机合法序列与非法序列（叫品不高于、无人叫时 X/XX、对方叫品后 X、已结束返回空）；`auctionState` 轮次与结束条件（4 Pass、3 Pass、野 Pass）；`ILLEGAL_TURN` |
| 定约推导 | 庄家为最先叫定约方花色的座位（开叫 1NT、后叫 3NT 定庄家）、X/XX 还原、Pass out → null、未结束返回当前定约 |
| 计分 | 现有回归用例全量搬入；另加：部分定约 50、成局 300/500、6/7 阶有/无局、X/XX 超墩与宕墩表逐格（含 1–13 宕枚举）、`parts` 加和 == `declarerScore`；`impsForDiff` 边界（19/20、49/50、…、3999/4000、负值对称） |
| 随机源 | 同 seed 同序列；不同 seed 不同；`fork` 不推进父流、路径等价；`next∈[0,1)`；`randomDeal` 恒为完整合法 Deal（1000 次） |
| 属性 | 叫牌合法性：`legalCalls` 返回的每个叫品 `isLegalAuction([...a, c])` 为真，非返回的为假（随机合法拍卖 + 穷举 `ALL_CALLS`）；`scoreContract` 一致性：`nsScore == (declarerSide==='NS' ? declarerScore : -declarerScore)`；X→XX 单调（比分不低于 X） |
| 性能 | `parseCard` 1e6 次 < 200ms；`scoreContract` 1e5 次 < 50ms；`legalCalls` 单次 < 2µs |
| 结构 | 包内无 `Math.random`/`Date.now`/DOM/Node 导入（导入扫描） |

## 10. 未决与假设

- 牌张编码定为花色在前，已在 `00-packages.md` / `L02` 同步；`L02` 的 `holds: ["SA"]` 示例一并改正。
- `parseContract(label, declarer)` 需要显式庄家；若后续 UI 需要不带庄家的定约串解析，再补 `parseContractBid`。
- `AuctionCall` 中 PBN 的 `AP`（全 Pass）语义属于站点 PBN 层：导入时转换为 4 个 `P`，本包不引入 `AP` 叫品。
- `addCard/removeCard` 纯函数化会改站点调用点（少量，集中在编辑/录入页）。
