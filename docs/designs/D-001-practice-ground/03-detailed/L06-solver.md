---
id: PD-L06
title: 练习场详细设计 L06 — 双明手求解适配（@hayato/bridge-solver）
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# L06 双明手求解适配（`@hayato/bridge-solver`）

> 上位：`../02-architecture.md` §2.3（仲裁用 solver）、§6（复用现有能力），`../04-testing.md` §1。本包把 `bridge-dds`（WASM）封装为**可在浏览器（Worker）与 Node（bench/服务端）共用的 `DdsSolver` 端口**，并把 DDS 的数组索引表归一化为按花色/座位取值的 `DdTable`。

## 1. 职责与非职责

- 职责：`DdsSolver` / `DdTable` 类型；DDS 输入编码（PBN Deal 串、dealer/vul/strain/seat 索引）与结果解码；浏览器 Worker 适配（复用现有 `src/workers/dd.worker.ts` 协议）与 Node 适配（`bridge-dds` 直接加载）；缓存键 `ddCacheKey` 与可组合缓存 `createCachedSolver`；超时、错误码、并发去重。
- 非职责：叫牌/仲裁逻辑（L05）、练习记录（P01）、DD 面板 UI（P03）、候选牌推演 `SolveBoardPBN` 的出牌层封装（L09 用，本包只暴露 DD 表）。

依赖：`@hayato/bridge-core`；运行时用 `bridge-dds`（仅适配器内部引入，不泄漏到类型）。

## 2. 类型

```ts
import type { Denom, Deal, Seat, Vulnerability } from "@hayato/bridge-core";

/** 归一化双明手表：tricks[denom][declarer] = 该座位做该定约（将牌=denom）可得的墩数 */
export interface DdTable {
  tricks: Record<Denom, Record<Seat, number>>;
  /** DealerPar 结果（NS 视角分数 + 原始合约串）；仲裁不需要，展示需要 */
  par?: { nsScore: number; contracts: string[] };
}

export interface DdsSolver {
  /** 异步求解（浏览器 Worker / Node 异步加载 WASM） */
  ddTable(deal: Deal, dealer: Seat, vulnerability: Vulnerability): Promise<DdTable>;
  /** Node 同步快速路径：仅在 WASM 已就绪时可用，否则抛 SOLVER_UNAVAILABLE */
  ddTableSync?(deal: Deal, dealer: Seat, vulnerability: Vulnerability): DdTable;
}

export type DdsErrorCode = "SOLVER_UNAVAILABLE" | "TIMEOUT" | "INVALID_DEAL" | "DDS_ERROR" | "BAD_REPLY";
export class DdsError extends Error { code: DdsErrorCode; cause?: unknown }

/** 浏览器 Worker 的最小结构接口：不依赖 DOM lib，便于单测注入假实现 */
export interface WorkerLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message" | "error", listener: (event: any) => void): void;
  removeEventListener(type: "message" | "error", listener: (event: any) => void): void;
  terminate?(): void;
}
```

## 3. DDS 编码映射（与现有 `dd.ts` / `dd.worker.ts` 一致）

| 维度 | 本包/`bridge-core` | DDS 枚举 |
| --- | --- | --- |
| 牌局串 | `dealToPbn(deal, "N")`（N 起手、`T` 表 10、四手以空格分隔） | `Cards` 字符串（`CalcDDTablePBN` 入参） |
| 庄家/首攻座位 | `Seat`（N/E/S/W） | 0=N 1=E 2=S 3=W（`SEATS.index`） |
| 局况 | `"None" | "NS" | "EW" | "All"` | 0=None 1=Both 2=NS 3=EW |
| 将牌（strain） | `Denom`（S/H/D/C/NT） | 0=S 1=H 2=D 3=C 4=NT |
| 结果 | `tricks[denom][seat]` | `resTable[strain][seat]`（5×4） |
| Par | `par.nsScore` / `par.contracts` | `DealerPar(...)` 的 `score`（NS 视角）/`contracts` |

```ts
export function toDdsDeal(deal: Deal): string;              // dealToPbn(deal, "N")
export function ddsDealerIndex(dealer: Seat): number;
export function ddsVulIndex(vulnerability: Vulnerability): number;
export function fromDdsTable(raw: number[][], par?: { score: number; contracts: string[] }): DdTable;
```

- `fromDdsTable` 校验 `raw` 形如 5 行 × 4 列且墩数 ∈ [0, 13]；否则抛 `BAD_REPLY`。**不做“修表”**。
- 任何 `INVALID_DEAL`（`validateDeal` 失败）在调用 DDS 前抛出，不把坏牌送进 WASM。

## 4. 适配器

### 4.1 Node / WASM 适配 `createNodeSolver`

```ts
export interface WasmSolverOptions { timeoutMs?: number }  // 默认 10_000
export async function createNodeSolver(opts?: WasmSolverOptions): Promise<DdsSolver>;
```

- 内部 `loadDds()`（`bridge-dds` 的异步初始化）只做一次并缓存模块；`ddTable` 同步调用 `CalcDDTablePBN` 后 `fromDdsTable`，用 `Promise.resolve()` 包成异步，`ddTableSync` 直接返回。
- 环境非 Node（无 WASM 加载能力）时 `reject(SOLVER_UNAVAILABLE)`，由上层决定降级（引擎仲裁 `degraded`，练习台隐藏 DD 按钮）。
- 该适配器仅被 `bridge-bench`、服务端（如需要）与测试使用；**不进入浏览器 bundle**（`bridge-dds` 在两处各自打包由站点决定）。

### 4.2 浏览器 Worker 适配 `createWorkerSolver`

```ts
export interface WorkerSolverOptions {
  timeoutMs?: number;          // 默认 30_000（与现有客户端一致）
  createWorker: () => WorkerLike; // 站点注入：() => new Worker(new URL('…/dd.worker.ts', import.meta.url), { type: 'module' })
}
export function createWorkerSolver(opts: WorkerSolverOptions): DdsSolver & { dispose(): void };
```

- 消息协议（与现有 `src/workers/dd.worker.ts` 保持一致，避免改 Worker）：
  - 请求 `{ id: number, kind: "dd", deal: string, dealer: number, vul: number }`
  - 回复 `{ id, ok: true, result: { table: number[][], par: { score, contracts } } }` 或 `{ id, ok: false, error: string }`
- 内部维护：`seq`、`pending: Map<id, {resolve, reject, timer}>`；每个请求一个 timeout（默认 30s，超时 `TIMEOUT` 并从 pending 移除；迟到的回复忽略）。
- Worker `error` 事件：reject 所有 pending（`DDS_ERROR`），标记 worker 失效，下一次调用按 `createWorker` 重建一次（重建失败则 `SOLVER_UNAVAILABLE`）。`dispose()` 终止 Worker 并 reject pending。
- Worker 内部串行计算，**并发多个请求由 Worker 顺序处理**；本包不做额外队列（DDS 自身快，实践中同时只有 1–2 个请求）。
- 站点 `src/lib/client/dd-client.ts` 迁移后只负责“构造 Worker + 调 `createWorkerSolver`”，解析/转换逻辑全部移入本包（`dd.ts` 的 `seatIndex/ddsVulnerability/ddTricks` 等移入或从本包 re-export）。

## 5. 缓存

```ts
export function ddCacheKey(deal: Deal, dealer: Seat, vulnerability: Vulnerability): string;
// = `${toDdsDeal(deal)}|${dealer}|${vulnerability}`（牌局串已规范化：N 起手、每家降序、无空格冗余）

export interface DdCachePort {
  get(key: string): DdTable | undefined | Promise<DdTable | undefined>;
  set(key: string, table: DdTable): void | Promise<void>;
}
export function createCachedSolver(base: DdsSolver, cache: DdCachePort): DdsSolver;
```

- `createCachedSolver`：命中直接返回（含 `par`）；未命中合并**同 key 的并发请求**（in-flight Map，只打一次 base）；失败不缓存；写入失败（配额/序列化错误）吞掉并继续返回结果。
- 浏览器实现：沿用现有 `dd-cache.ts` 的 localStorage 存储（上限 4000 条，key 改为本包 `ddCacheKey`），缓存值形态为 `DdTable`；旧的 `DdResult` 缓存键带 vul 枚举字符串 `'None'|'All'`，**新键与旧缓存不兼容，缓存版本号升一版**（`hayato.dd.cache.v3`），旧条目自然淘汰。
- 缓存键与 DDS 版本绑定：`ddCacheKey` 可加 `CACHE_VERSION = 3` 前缀常量，`bridge-dds` 升级若改变结果需手动升版本（在包 README 注明）。

## 6. 错误与降级约定

| 场景 | 抛出/返回 | 调用方（L05 仲裁） |
| --- | --- | --- |
| 无 solver / WASM 加载失败 / Worker 创建失败 | `DdsError(SOLVER_UNAVAILABLE)` | `arbitration.degraded = true`，退回快速路径 |
| 超时 | `DdsError(TIMEOUT)` | 同上（`ArbitrationTrace.degraded`） |
| 牌不完整/重复 | `DdsError(INVALID_DEAL)` | 属于程序错误：不降级，测试/开发期直接暴露（仲裁中对本次采样牌记失败计数） |
| Worker/ WASM 报错 | `DdsError(DDS_ERROR)` | 同上降级 |
| 回复结构异常 | `DdsError(BAD_REPLY)` | 同上降级 |

- 本包不做重试（DDS 失败重试代价高且不确定），由调用方决定。
- `DdsSolver.ddTable` 返回的 `DdTable` 是纯 JSON 可序列化对象（可进 `dd_json` 记录与缓存）。

## 7. 与引擎、练习台、bench 的衔接

- 引擎（L05）：`SolverPort = { ddTable(deal, dealer, vul): Promise<DdTable> }`，本包 `DdsSolver` 结构兼容，直接传入；仲裁只在浏览器 Worker / Node solver 可用时运行。
- 练习台（P03）：叫牌结束“查看双明手”→ `createCachedSolver(createWorkerSolver(...), localCache)` → `ddTable` → 复用现有 `dd-panel` 的 4×5 表 + Par 展示；同一副牌重复查看走缓存。
- `bridge-bench`：`createNodeSolver()` + 固定牌例快照/语料门禁；benchmark 计时不含首次 WASM 加载。

## 8. 测试清单（`../04-testing.md` §1 A/E/I）

| 类别 | 内容 |
| --- | --- |
| 索引映射 | `fromDdsTable` 对 5×4 固定夹具逐格映射正确；`toDdsDeal` 与现有 `dealForDds` 输出一致（迁移前采集若干牌例做对照）；`ddsDealerIndex/ddsVulIndex` 四值；非法维度/墩数 → `BAD_REPLY` |
| 已知结果 | 冻结夹具：2–3 副固定牌（不同局况/庄家）的期望 `DdTable` 全表快照（由 `bridge-dds` 生成后冻结）；`toDdsDeal` 换手/换局况不影响其他格 |
| 适配器 | 假 Worker：正常回复按 id 配对（乱序回复正确 resolve）、`ok:false` → DDS_ERROR、超时 → TIMEOUT（短 timeout 注入）、worker error → 全体 reject + 重建、`dispose` 清理；假 WASM 模块：初始化只一次、`ddTableSync` 在就绪前抛 SOLVER_UNAVAILABLE |
| 缓存 | 同 key 二次调用只打 base 一次；并发同 key 只打一次；失败不写缓存；写缓存抛错不影响返回；`ddCacheKey` 稳定性（同牌不同构造顺序 key 相同） |
| 错误 | `INVALID_DEAL` 在调用 solver 前抛；`DdsError.code` 全枚举 |
| 集成 | Node solver 跑 10 副随机牌，结果与浏览器假 Worker（跑同一 `bridge-dds` 调用路径）在测试环境一致（Node 单测里仅跑 Node 路径；浏览器路径由 E2E 覆盖） |
| 边界 | 无 `bridge-dds` 环境（mock 加载失败）→ SOLVER_UNAVAILABLE 不崩溃 |
| 结构 | 包源码不引入 DOM 类型（`lib: ["ES2022"]` 编译通过）、不依赖 `@/`/Next/React |

## 9. 性能与预算

- Node 单副 `CalcDDTablePBN` 典型 1–10ms（随牌型复杂度变化）；首次 WASM 加载一次性 50–300ms，不计入单副预算。
- 仲裁场景一轮最多调用 `samplesPerCandidate × maxCandidates` 次（默认 24×4=96），全部命中缓存；有缓存时单次返 < 1ms（浏览器 localStorage 同步读取除外，走异步适配避免阻塞）。

## 10. 未决与假设

- `solveNextCards`（候选出牌打分，现有 Worker 的 `kind: "play"`）不在阶段 1 范围；L09 打牌阶段再在 `bridge-solver` 增补 `nextCardScores(state)` 接口，复用同一 Worker 协议。
- `par` 的合约串格式化（`"3S-EW"` → 展示文案）留在站点 `dd.ts` 展示层，不放进本包（本包只保留原始 `contracts` 与 `nsScore`）。
- 浏览器与服务端的 `bridge-dds` 版本须一致（`package.json` 锁版本），保证同一牌结果与缓存键语义一致。
