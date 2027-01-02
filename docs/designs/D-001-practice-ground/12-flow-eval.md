---
id: PD-001-12
title: D-001 · 12 全流程 + 双明手对照评测（flow-eval）
status: active
parent: D-001
created: 2027-01-01
last_updated: 2027-01-01
---

# D-001 · 12 全流程 + 双明手对照（flow-eval）

## 1. 为什么需要它
- 黄金集只验证局部规则；BridgeBidder 557 是“单步期望叫品”对照；自对弈只统计 fallback。
- 这些都不能回答：“**体系从头叫到结束的最终定约，和双明手最优（PAR）差多少？**”
- `flow-eval`：**固定完整牌集 → 自对弈到叫牌结束 → 最终定约 → DDS 4×5 双明手表 + PAR → 实际定约在双明手下的复式得分 vs PAR → IMP 差**，形成可回归的端到端质量指标。

## 2. 实现（2027-01-01 扩到 200 副 × 双场景）
- `packages/bridge-bench/src/flow.ts`
  - `generateFlowBoards(n, prefix)`：固定种子发完整牌；庄位按 N/E/S/W 轮转，局况按每 4 副轮转 4 种，因此 16 副覆盖 4 庄位 × 4 局况。
  - `evaluateFlowBoard(system, board, solver, { mode: 'no-opponent' | 'with-opponent', oppSystem? })`：
    - `no-opponent`：NS 由引擎自叫（搭档代叫），EW 自动 Pass（与练习场“无对手”一致；`userSeat=null` 时引擎内部 `engineSeats`/`autoCall` 对 EW 自动 Pass）。
    - `with-opponent`：NS/EW 都用体系自对弈；EW 可用独立 `oppSystem`（`systemForSeat` 按座位方选择）。
    - `deriveContract` → `solver.ddTable`（bridge-dds WASM：`CalcDDTablePBN` + `DealerPar`）→ `scoreContract` → `diffNs = actualNs - parNs` → `impsForDiff` → `parMatch`（解析 `4S-EW` / `1S-E+1` / `2C-NS+1` / `4S*-NS-2`）。
  - 额外记录：每副 `modeCounts`、`fallbackSteps`、`stateIds`（决策 ruleId 反查状态）。
  - `summarizeFlow`：PAR 命中率、平均/总绝对 IMP、大输（≥8 IMP）、Pass out、加倍定约、平均阶数、定约分布、fallback 率、访问状态数。
  - `evaluateFlow(system, boards, solver, { modes })`：按场景输出 `scenarios[]`，并给总体 `summary`。
- CLI：`bridge-bench flow-eval [--file boards.json] [--boards n] [--modes no-opponent,with-opponent] [--out report.json] [--json]`（根脚本 `npm run flow:eval`）。
- 固定牌集：`packages/bridge-bench/golden/two-over-one-gf/flow-boards.json`（**200 副**，`flow-golden-000..199`，16 副覆盖 4 庄位×4 局况；原 16 副已扩展）。
- `bridge-dds@1.4.0` 的 Node ESM import 缺 `.js` 扩展名 → `scripts/fix-bridge-dds.mjs` + `postinstall`。
- 测试：`packages/bridge-bench/tests/flow.test.ts`（6）：PAR 字符串解析、单副计分/IMP、汇总指标、固定牌集完整性（200 副/4 庄位/4 局况）、双场景（无对手 EW 自动 Pass / 有敌手）、真实 bridge-dds 求解。

## 3. 基线（v24，2027-01-01，200 副 × 2 场景）

来源：`baselines/flow-report-v24.json`（`npm run flow:eval -- --file ...` 实跑，错误 0）。

| 指标 | 无对手（EW 自动 Pass） | 有敌手（NS/EW 均引擎） |
| --- | ---: | ---: |
| 牌数 / 错误 | 200 / 0 | 200 / 0 |
| Pass out | 45 | 1 |
| 加倍定约 | 0 | 22 |
| 平均阶数 / 平均叫品 | 2.50 / 7.61 | 2.55 / 8.10 |
| PAR 命中 | **7/200（3.5%）** | **7/200（3.5%）** |
| 相对 PAR 平均绝对 IMP | **7.24**（总 1447） | **7.45**（总 1490） |
| 大输（≥8 IMP） | 90 | 97 |
| fallback 步 / 率 | 6 / 0.4% | 57 / 3.4% |
| 模式分布 | hard 1499, soft 15, fallback 6, semantic 2 | hard 1503, soft 55, fallback 57, semantic 5 |
| 访问状态数 | 63 | 107 |

说明与结论：
- **无对手 45 副 Pass out** 中有相当一部分是 NS 两家都弱、EW 有好定约但 EW 被强制 Pass（无对手练习模式的设计如此），因此与全桌 PAR 对照天然吃亏；报告分开列了两个场景，不混为一个数字。
- **有敌手仍有 22 个加倍定约**（如 `2Sx`×4、`2Hx`×4、`1Sx`×3、`2Dx`×3 等）。本轮已修掉负加倍/重开叫加倍被 Pass 掉成 `1Dx`/`1Sx` 的 23 个（45→22），剩余主要是竞争叫牌/惩罚加倍标准过松，需要下一轮体系化重做（不是再补一条规则）。
- **PAR 命中 3.5%、平均偏差 7.4 IMP** 说明全流程质量仍差；最大问题在：竞争叫牌后续、成局/满贯判断、低阶加倍与逃叫。
- 与单步 BB 对照的区别：BB 67.9% 是单步期望命中率，flow 是端到端最终定约对 PAR；两者不能互相替代。

## 4. 与“完备性 / 图灵完备”的关系
- flow-eval 是**抽样评测 + 回归基线**，不是完备性证明；它保证“每次改动都能看到端到端质量的真实变化”，配合黄金集/形式化分层（L0–L5）作为工程闭环。
- 规则 DSL + facts + action 是有限配置语言，不是计算模型；图灵完备会引入不可判定性，不能证明叫牌正确/完备。完备性靠可判定静态检查、形式化反例（Z3 L1）、场景枚举、有界模型检查、属性 fuzz、固定语料与 DD 基线门禁。
