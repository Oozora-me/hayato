---
id: PD-00
title: 练习场详细设计 00 — 包结构、公共 API 与迁移
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# 00 包结构、公共 API 与迁移

> 上位：本需求包 `../README.md`（索引）、`../01-requirements.md`（需求与决策）、`../02-architecture.md`（架构与包拆分）、`../04-testing.md`（验证）。本文与同目录 `L*.md` 是实现级详细设计：写清类型、接口、算法、边界与测试点，可直接对照开工。冲突时以需求包决策为准并回写。

## 1. workspace 布局

仓库根 `package.json` 增加：

```json
{
  "workspaces": ["packages/*"],
  "scripts": {
    "workspace:typecheck": "npm run typecheck -ws --if-present",
    "workspace:test": "npm run test -ws --if-present"
  }
}
```

目录：

```
packages/
  bridge-core/         L01  基础领域模型与规则（牌、叫牌、定约、计分）
  bridge-constraints/  L02  手牌约束语言与求值
  bridge-deal/         L03  按约束发牌
  bridge-system/       L04  叫牌体系的表达与校验
  bridge-engine/       L05  叫牌决策引擎
  bridge-solver/       L06  双明手求解适配
  bridge-advice/       L07  LLM 可选增强层（阶段 2）
  bridge-analysis/     L08  体系质量分析（阶段 3；Z3 精确分析，Node/服务端/CLI）
  bridge-play/         L09  打牌与演练（后续）
  bridge-bench/        CLI 工具（不是 lib）
```

**粒度原则**：一个包 = 一个能力域 + 一组稳定的公共 API；不按单个小函数/小类型拆包，也不把多个互相无关的能力塞一个包。阶段 1 只建 `core / constraints / deal / system / engine / solver` 六个。

每个包统一形态（示例）：

```json
{
  "name": "@hayato/bridge-constraints",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "dependencies": { "@hayato/bridge-core": "*" },
  "scripts": { "typecheck": "tsc -p tsconfig.json --noEmit", "test": "vitest run" }
}
```

- **内部包直接导出 TS 源码**（不预编译）；hayato 的 `next.config.ts` 加 `transpilePackages: ["@hayato/bridge-core", "…"]`。根 `tsconfig.json` 能解析包 `exports` 到 `.ts`。
- 每个包自带 `tsconfig.json`（`extends` 根配置、`strict: true`、`include: ["src","tests"]`）；包间只能用包名互导，禁止相对路径跨包。

## 2. 包清单（每个包是干嘛的）

| 包 | 它是什么 / 具体做什么 | 不做什么 | 阶段 | 依赖 |
| --- | --- | --- | --- | --- |
| `@hayato/bridge-core` | **基础领域模型与规则**。牌张/花色/座位/局况/手牌/牌局类型与工具；PBN 手牌解析；叫品与契约表示、`legalCalls`、定约推导；复式计分与 IMP；`Rng` 端口与 `createRng` | 不碰体系、约束、DDS、存储 | 1 | — |
| `@hayato/bridge-constraints` | **手牌约束语言**。`Constraint` 表达式（HCP/长度/牌型/指定牌/逻辑/引用/evaluator）、Shape 模式解析、evaluator 注册表（hcp/controls/ltc/…）、硬求值、软分 `scoreSoft`、`describe`/`negate` | 不发牌、不读体系、不定义规则优先级 | 1 | core |
| `@hayato/bridge-deal` | **按约束发牌**。`DealSpec`、predeal/指定牌、拒绝采样、seed 可复现、尝试上限、不可满足诊断、SmartStack（阶段 2）、脚本钩子接口 | 不做叫牌/推理、不读体系 | 1 | core, constraints |
| `@hayato/bridge-system` | **叫牌体系的表达与校验**。规则森林/共享子树、`stateKey`、`when`（叫牌事实）/`requires`（手牌约束）、shows/denies/establishes/alert 模型；schema 与 YAML/JSON；模板展开与 pattern；结构静态校验 `validateSystem` | 不做决策/仲裁（引擎的事） | 1 | core, constraints |
| `@hayato/bridge-engine` | **叫牌决策引擎**。匹配、硬/软/仲裁三层裁决、候选与排除原因、推理链、派生 denies、约束上下文、fallback、`establishes` 生命周期、`AuctionSession`（增量/撤销/重放）、`chooseBid`/`explainBid` | 不做 DDS 计算（注入 `SolverPort`）、不调 LLM、不发牌 | 1 | core, constraints, system |
| `@hayato/bridge-solver` | **双明手求解适配**。`DdsSolver` 接口 + bridge-dds 实现（Node / 浏览器 Worker 协议）、缓存键、结果表结构 `DdTable` | 不管叫牌与规则 | 1 | core |
| `@hayato/bridge-advice` | **LLM 可选增强层**。`Advisor` 接口、prompt 构造、输出结构化解析与校验；不含网络传输（由 hayato 的 API 客户端实现） | 不决策、不写约束上下文 | 2 | core, system, engine |
| `@hayato/bridge-analysis` | **体系质量分析**。规则冲突/覆盖缺口/不可达检测，**集成 Z3**（`z3-solver` 精确求解）+ 采样兜底，产出反例手牌 / UNSAT core；供编辑器与 CLI 使用 | 不改体系、不参与实时决策；不进浏览器 bundle | 3 | core, constraints, system, `z3-solver@5.5.0` |
| `@hayato/bridge-play` | **打牌与演练**。合法出牌、牌墩与结果、play-line 解析与校验 | 不管理练习记录（站点层的事） | 后续 | core, solver |
| `@hayato/bridge-bench`（CLI） | **测试与调参工具**。黄金集、语料门禁、`bench:bridgebidder`、`bench:redeal`、`tune-engine` | 不是 lib，不发布 | 1 起 | 全部 |

**依赖没有环**：`engine` 不导入 `solver / advice / analysis`，它们都是调用方注入接口或上层可选包；`advice` 依赖 `engine` 只取决策类型。

## 3. 端口与基础设施（注入）

| 端口 | 声明位置 | 形状（示意） | 浏览器实现 | Node/CLI 实现 |
| --- | --- | --- | --- | --- |
| `Rng` | `bridge-core` | `{ next(): number; fork(label: string): Rng }`，内置 `createRng(seed)`（mulberry32） | 同 | 同 |
| `Clock` | 使用方各自声明 | `{ now(): number }`，默认 `Date.now` | 同 | 同 |
| `SolverPort` | `bridge-engine` | `{ ddTable(deal, dealer, vul): Promise<DdTable> }`（与 `DdsSolver` 结构兼容） | `DdsSolver`（Worker） | `DdsSolver`（bridge-dds） |
| `SamplerPort` | `bridge-engine` | 见 L05 §2.3（由 `bridge-deal` 适配注入） | 同 | 同 |
| `Advisor` | `bridge-advice` | 见 L07 | `/api/practice/advice` 客户端 | 测试 stub |
| `SmtBackend` | `bridge-analysis`（L08 §8） | `{ solve(query): Promise<SmtResult> }` | 不提供（浏览器只跑采样） | `createZ3Backend()`（动态 import `z3-solver`） |

随机性只来自 `Rng`；除 `Clock` 外，包内不得调用 `Math.random()`/`Date.now()`。

## 4. 各包公共 API 签名总览

### 4.1 `@hayato/bridge-core`

```ts
export type Seat = "N" | "E" | "S" | "W";
export type Suit = "S" | "H" | "D" | "C";
export type Denom = Suit | "NT";
export type Rank = "A" | "K" | "Q" | "J" | "T" | "9" | "8" | "7" | "6" | "5" | "4" | "3" | "2";
export type Card = `${Suit}${Rank}`;                 // 花色在前（PBN 风格）："SA"、"HT"
export type Side = "NS" | "EW";
export type Vulnerability = "None" | "NS" | "EW" | "All";   // 与 PBN/DB/DDS 一致
export type Hand = Record<Suit, Rank[]>;             // 每门降序
export type Deal = Record<Seat, Hand>;
export interface Rng { next(): number; fork(label: string): Rng }
export function createRng(seed: number | string): Rng;

// 牌与座位
export function nextSeat(seat: Seat, step?: number): Seat;
export function partnerOf(seat: Seat): Seat;
export function sideOf(seat: Seat): Side;
export function lenOf(hand: Hand, suit: Suit): number;
export function suitLengths(hand: Hand): [number, number, number, number];
export function shapeOf(hand: Hand): string;         // 降序展示串 "5-3-3-2"
export function handHcp(hand: Hand): number;
export function parseCard(raw: string): Card | null;
export function parseHand(text: string): Hand;
export function formatHand(hand: Hand): string;
export function parseDealPbn(text: string): { deal: Deal; startSeat: Seat; errors: string[] };
export function dealToPbn(deal: Deal, startSeat?: Seat): string;

// 叫牌
export type Call = "P" | "X" | "XX" | `${1|2|3|4|5|6|7}${"C"|"D"|"H"|"S"|"NT"}`;
export interface Contract { level: 1|2|3|4|5|6|7; denom: Denom; doubled: 0|1|2; declarer: Seat }
export function auctionState(auction: readonly Call[], dealer: Seat): AuctionState;
export function legalCalls(auction: readonly Call[], seat: Seat): Call[];
export function isLegalAuction(auction: readonly Call[], dealer: Seat): boolean;
export function isAuctionEnded(auction: readonly Call[]): boolean;
export function deriveContract(auction: readonly Call[], dealer: Seat): Contract | null;
export function contractLabel(c: Contract): string;
export function parseContract(label: string, declarer: Seat): Contract | null;

// 计分
export interface ScoreInput { contract: Contract; tricks: number; vulnerability: Vulnerability }
export interface ScoreBreakdown { nsScore: number; declarerScore: number; declarerSide: Side; made: boolean; target: number; delta: number; parts: {...} }
export function scoreContract(input: ScoreInput): ScoreBreakdown;
export function impsForDiff(diff: number): number;
```

### 4.2 `@hayato/bridge-constraints`

见 `L02-constraints.md`。核心导出：`Constraint`、`HandView`、`handView`、`evaluate`、`matches`、`validateConstraint`、`scoreSoft`、`describe`、`negate`、`toNnf`、`simplify`、`parseShape`、`matchShape`、`createRegistry`、`DEFAULT_SOFT_WEIGHTS`。

### 4.3 `@hayato/bridge-deal`

```ts
export interface DealSpec {
  dealer: Seat;
  vulnerability: Vulnerability;
  seats?: Partial<Record<Seat, Constraint>>;     // 各座位发牌约束
  predeal?: string[];                            // 预置牌（L03 §3.2："N:SA SK SQ H7"）
  fixedCards?: Partial<Record<Card, Seat>>;
  seed: number | string;
  maxAttempts?: number;                          // 默认 200_000
  preferBalanced?: boolean;                      // SmartStack（阶段 2，阶段 1 忽略）
  accept?: (deal: Deal) => boolean;              // 后置谓词（如 DD 过滤），不序列化
}
export interface DealResult { deal: Deal; seed: string; attempts: number }
export class DealUnsatisfiableError extends Error { code: "DEAL_UNSATISFIABLE"; seed: string; attempts: number; hint: string[] }
export function dealConstrained(spec: DealSpec, opts?: { rng?: Rng; onAttempt?: (n: number) => void }): DealResult;
export function generateDeals(spec: DealSpec, count: number, opts?: { startSeed?: number | string }): DealResult[];
export function validateDealSpec(spec: unknown): DealSpec;
export function explainDealFailure(spec: DealSpec, attemptLimit?: number): string[];
export function createSampler(defaultSeed?: string): SamplerPort;   // 给 bridge-engine 仲裁采样
```

### 4.4 `@hayato/bridge-system`

见 `L04-system.md`。核心导出：

```ts
export interface SystemDoc {
  schemaVersion: 1; id: string; name: string; description?: string; version: number;
  config?: Record<string, ConfigValue>;           // 体系参数默认值
  conventions?: Record<string, ConventionDef>;    // 约定叫声明（key=id，含 enabled）
  namedConstraints?: Record<string, Constraint>;
  trees: SysTree[];                               // 规则森林
  sharedTrees?: Record<string, SysTemplate>;      // 共享子树（可用完整 pattern）
}
export function loadSystem(doc: SystemDoc, opts?: { overrides?: SystemOverrides }): LoadedSystem;
export function validateSystem(doc: SystemDoc): ValidationReport;
export function resolveContext(loaded: LoadedSystem, auction: readonly Call[], dealer: Seat, seat: Seat): ResolvedContext | null;
export function computeCallFacts(ctx: FactContext): CallFacts;
export function evaluateWhen(when: CallFacts | undefined, facts: CallFacts): { ok: boolean; reason?: string };
export function stateKeyOf(auction: readonly Call[], dealer: Seat, opts?: { vulnerability?: Vulnerability; configDigest?: string }): string;
export function importJson(text: string): SystemDoc;  export function exportJson(doc: SystemDoc): string;
export function importYaml(text: string): SystemDoc;  export function exportYaml(doc: SystemDoc): string;
export function patchSystemOverrides(overrides: SystemOverrides | undefined, patch: SystemOverrides): SystemOverrides;
export const BUILTIN_SYSTEMS: readonly SystemDoc[];  // 预置体系（JSON 模块随包分发）
```

### 4.5 `@hayato/bridge-engine`

见 `L05-engine.md`。核心导出：`createSession`、`chooseBid`、`explainBid`、`applyCall`、`undoTo`、`replaySession`、`EngineConfig`、`CallDecision`、`AuctionSession`、`NoMatchError`、`SystemConflictError`。

### 4.6 `@hayato/bridge-solver`

见 `L06-solver.md`。

```ts
export interface DdTable { tricks: Record<Denom, Record<Seat, number>>; par?: { nsScore: number; contracts: string[] } }
export interface DdsSolver {
  ddTable(deal: Deal, dealer: Seat, vulnerability: Vulnerability): Promise<DdTable>;
  ddTableSync?(deal: Deal, dealer: Seat, vulnerability: Vulnerability): DdTable;
}
export interface DdCachePort { get(key: string): DdTable | undefined | Promise<DdTable | undefined>; set(key: string, table: DdTable): void | Promise<void> }
export function createNodeSolver(opts?: { timeoutMs?: number }): Promise<DdsSolver>;       // Node 直接加载 bridge-dds
export function createWorkerSolver(opts: { createWorker: () => WorkerLike; timeoutMs?: number }): DdsSolver & { dispose(): void };
export function createCachedSolver(base: DdsSolver, cache: DdCachePort): DdsSolver;
export function ddCacheKey(deal: Deal, dealer: Seat, vulnerability: Vulnerability): string;
```

### 4.7 `@hayato/bridge-advice`

见 `L07-advice.md`。

```ts
export type AdviceKind = "polish" | "diagnose" | "suggest" | "dealSpec" | "systemDraft" | "explain";
export interface Advisor { advise(req: AdviceRequest): Promise<AdviceResult | null> }
export function buildAdvicePrompt(req: AdviceRequest): { system: string; user: string; promptVersion: string };
export function parseAdviceResponse(kind: AdviceKind, raw: string, opts?: { candidates?: readonly Call[] }): AdviceResult;
```

### 4.8 `@hayato/bridge-analysis`

见 `L08-analysis.md`。核心导出：`analyzeSystem`（async，可开 Z3）、`analyzeSystemSync`（仅采样）、`createZ3Backend`、`AnalysisReport`、`AnalysisFinding`；实现细节与降级规则见 L08。

### 4.9 `@hayato/bridge-play`（后续）

合法出牌、牌墩赢张、play-line 解析与与 DDS 结果校验——阶段定稿。

### 4.10 `@hayato/bridge-bench`（CLI）

```
bridge-bench validate-systems [--report]
bridge-bench bench-bridgebidder --corpus <path> [--out report.json]
bridge-bench bench-redeal --constraints <file> [--samples N]
bridge-bench tune-engine [--corpus <path>]      # 扫 EngineConfig 参数并输出敏感度报告
```

## 5. 与现有 `src/lib/core` 的迁移

| 现有文件 | 去向 | 阶段 |
| --- | --- | --- |
| `src/lib/core/cards.ts` | 基础牌张/座位/手牌工具 → `bridge-core`；展示相关留原处 | 1 |
| `src/lib/core/auction.ts` | 叫品类型、合法叫牌、定约推导 → `bridge-core`；PBN 文本解析留站点或另作子导出 | 1 |
| `src/lib/core/scoring.ts` | `scoreContract`/`scoreDiffToImps` → `bridge-core` | 1 |
| `src/lib/core/pbn.ts` | 手牌解析 → `bridge-core`；整副 PBN 解析（依赖 Board）留站点 | 1 部分 |
| `src/lib/core/dd.ts` / `dd-client.ts` 等 | DDS 索引与适配 → `bridge-solver`；Board 相关留站点 | 1 |
| `src/lib/core/board.ts`、`tags.ts`、`meta.ts`、`play-record.ts`、`play-line.ts` | 站点模型，留在 `src/lib/core`（不在本次范围） | — |

迁移只搬**纯函数与类型**；站点自有模型（Board、tag、本地存储）不动。迁完 hayato 改为 import 包；原文件不保留两套实现（一步改完或短暂 re-export 后删除）。

## 6. 边界执行与质量门槛

- 导入扫描单测（`tests/architecture/packages-boundary.test.ts`）：遍历 `packages/*/src/**`，禁止导入 `next`、`react`、`@/`、`node:fs`、`node:child_process`、`sqlite3`、`better-sqlite3`、`indexeddb` 等；只允许相对导入、同 workspace 包名、以及白名单依赖（`zod`；`bridge-system` 另可用 `yaml`；`bridge-analysis` 可用 `z3-solver`；`bridge-solver` 可用 `bridge-dds`）。
- 每个包独立 `typecheck` + `test`；根 CI 跑 `workspace:typecheck && workspace:test`。
- 覆盖率门禁针对 `core / constraints / deal / system / engine`：行 ≥ 90%、分支 ≥ 80%。
- 性能预算（Node，M 系列）：`evaluate` 单约束 p95 < 50µs；`chooseBid` 无仲裁 p95 < 20ms；`dealConstrained` 典型约束 ≥ 1000 副/秒。
- 内部包不对外发布；破坏性 API 变动在 PR 描述标注 `api: breaking` 并同步更新本文件 §4。

## 7. 详细设计文档清单

| 文档 | 覆盖包/主题 | 状态 |
| --- | --- | --- |
| `00-packages.md`（本文） | 包结构、公共 API、迁移 | 初稿 |
| `L01-core.md` | `bridge-core`（牌、叫牌、定约、计分、Rng） | **已写** |
| `L02-constraints.md` | `bridge-constraints` | **已写** |
| `L03-deal.md` | `bridge-deal` | **已写** |
| `L04-system.md` | `bridge-system` | **已写** |
| `L05-engine.md` | `bridge-engine` | **已写** |
| `L06-solver.md` | `bridge-solver` | **已写** |
| `L07-advice.md` | `bridge-advice` | **已写** |
| `L08-analysis.md` | `bridge-analysis`（含 Z3 集成） | **已写** |
| `L09-play.md` | `bridge-play`（后续阶段，领域模型先行） | **已写** |
| `P01-data-model.md` | 表结构、迁移、快照、IndexedDB | **已写** |
| `P02-api.md` | 路由契约、鉴权、错误码 | **已写** |
| `P03-ui.md` | 页面、组件、状态 | **已写** |
| `P04-verification.md` | 黄金集格式、CI 分层、bench 细节 | **已写** |
