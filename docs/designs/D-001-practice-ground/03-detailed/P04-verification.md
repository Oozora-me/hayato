---
id: PD-P04
title: 练习场详细设计 P04 — 验证工具、黄金集与 CI 分层
status: draft
created: 2026-12-31
last_updated: 2026-12-31
---

# P04 验证工具、黄金集与 CI 分层

> 上位：`../04-testing.md`（测试与验证设计、验收标准）、`../02-architecture.md` §4.4（与 BridgeBidder 的质量门槛）、`../05-release.md` §2（发布门槛）。本文是**可执行细节**：黄金集格式与来源、`bridge-bench` 命令契约、语料门禁指标、外部对照（BridgeBidder / redeal）、参数调优 `tune-engine`、CI 分层与快照/变异/属性测试落点。

## 1. 黄金集（回归题库）

### 1.1 定位
改一条规则/引擎后运行它，任何一步（叫品、命中规则、Alert、mode）不一致立即失败。**不是**“AI 对拍真理”，是**我们确认过的体系行为**的冻结断言。

### 1.2 文件格式（`packages/bridge-bench/golden/<systemId>/*.json`）

```json
{
  "schemaVersion": 1,
  "system": "two-over-one-gf",
  "overrides": { "config": {}, "conventions": { "stayman": true } },
  "cases": [
    {
      "id": "open-1nt-balanced-15",
      "source": "rule-list",                  // rule-list | textbook | bridgebidder-category | user | smoke
      "note": "开叫 1NT 基线：均型 15 点",
      "dealer": "N", "vulnerability": "None",
      "userSeat": "S", "mode": "no-opponent",
      "deal": "N:AQ4.KJ3.QJ2.KQ4 E:... S:... W:...",
      "expected": [
        { "seat": "N", "call": "1NT", "ruleId": "r_open_1nt", "alert": false, "mode": "hard" },
        { "seat": "E", "call": "P", "ruleId": null, "mode": "fallback" }
      ]
    }
  ]
}
```

字段约定：
- `overrides`：本组用例的体系覆盖（未写用体系默认）；用例可再写 `case.overrides` 局部覆盖（合并）。
- `deal`：紧凑 PBN（`N:… E:… S:… W:…`，各家 13 张、`T` 表 10）；`userSeat` 为空表示全引擎自对弈（`mode: "selfplay"`，供规则覆盖用）；`mode` ∈ `no-opponent | with-opponent | selfplay`。
- `expected`：按叫牌顺序**逐叫**；`ruleId` 必须与 `CallDecision.ruleId` 一致（`anyOf` 取主规则）；`call` 必填；`alert` 断言 `alert.required`；`mode` 断言 `CallDecision.mode`；对 `fallback/undiscussed` 用 `ruleId: null`。可选的 `showsDenies` 断言（`{ shows: string[], denies: string[] }`，用 `describe` 快照文本）用于对推理敏感的用例。
- `meta`（框架写入）：首次通过时的提交 hash、时间（`bench` 生成 `*-lock.json` 或在报告里记录；不写回源文件）。
- 断言失败输出：用例 id、第几步、期望 vs 实际（call/ruleId/mode/alert）、该步候选表摘要（供定位）。

### 1.3 来源与准入（`../04-testing.md` §1 C 的执行版）

| 来源 `source` | 内容 | 谁确认 |
| --- | --- | --- |
| `rule-list`（主） | 按体系**规则清单**（阶段 1 先出 2/1GF 清单逐条确认）为每个可达状态、每条规则至少 1 个命中例 + 1 个邻接反例（不命中） | 规则清单经用户逐段确认 |
| `textbook` | 体系教材/说明书里的示例牌例，记录出处与页码 | 助手整理 → 用户抽查 |
| `bridgebidder-category` | **只取类别清单**（开叫/2/1/1NT/弱二/竞争/支持加倍/RKC/fallback 等），独立重写等价用例；**不拷其文件**（仓库无 LICENSE） | 助手 + 用户抽查 |
| `user` | 用户提供的典型牌例，逐叫对拍后入集 | 用户 |
| `smoke` | 极简基线（每类叫牌 1–2 例），PR 必跑 | 自动 |

准入：预期必须可追溯到已确认的规则清单或用户确认；不允许以 LLM 输出作为预期；未覆盖节点报告驱动补例（`validate-systems --report` 输出未命中规则/未覆盖 state 清单）。

### 1.4 覆盖报告（`validate-systems --report`）

- 输出：通过/失败用例数、**规则覆盖率**（黄金集中至少命中 1 次的 ruleId 数 / 全部规则数；要求阶段 1 门禁 ≥ 95%，逐阶段提升）、**状态覆盖**（至少有一条合法序列经过的 state / 全部 state；100%）、未覆盖清单（stateId、ruleId）、`fallback/undiscussed` 用例数（完整体系应为 0）、运行耗时。
- 未覆盖项写入报告但**阶段 1 门禁只对失败用例与 fallback 计数阻塞**；覆盖率作为评审指标逐周提升（对应 04-testing §1 C “未命中 0、冲突 0” 的平台）。

## 2. `bridge-bench` CLI 契约（`@hayato/bridge-bench`，非 lib）

```
bridge-bench validate-systems [--system <id>] [--golden <dir>] [--report] [--json]
bridge-bench corpus-gate --system <id> [--corpus <dir>] [--gate <gate.json>] [--json]
bridge-bench bench-bridgebidder --corpus <dir> --python <path-to-python> [--out <file>]
bridge-bench bench-redeal --spec <file.json> [--samples N] [--json]
bridge-bench tune-engine --system <id> [--corpus <dir>] [--golden <dir>] [--out <file>] [--seed <n>]
bridge-bench analyze-systems --system <id> [--smt] [--fail-on error] [--json]   # L08（阶段 3）
```

约定：
- 退出码：`0` 全过；`1` 有失败用例/门禁超限；`2` 输入/环境错误（如 system 不存在、Z3 不可用但 `--smt` 强制）。
- `--json` 输出机器可读报告；默认人类可读摘要 + 失败明细。
- 脚本挂到根 `package.json`：`validate:systems`、`corpus:gate`、`bench:bridgebidder`、`bench:redeal`、`tune:engine`、`analyze:systems`。
- CLI 内部直接 import 各 workspace 包（Node 运行），不经过 HTTP；`bridge-bench` 不进入站点 bundle。

## 3. 语料门禁（`corpus-gate`）

| 指标 | 定义 | 阶段 2 目标（对齐 D34） |
| --- | --- | --- |
| `nomatch` | 引擎代叫时出现 `NoMatchError` 的次数 | **= 0**（出现即失败） |
| `fallback_rate` | 引擎代叫中 `mode in (fallback, undiscussed)` 占比（按叫牌步数） | 阶段 1 记录；阶段 2 完整体系 **= 0** |
| `illegal` | 自对弈中产生非法叫品/非终止牌局 | **= 0** |
| `par_loss` | 最终定约相对双明手 Par 的得分差（IMP 或原始分，按 DDS Par 计算，绝对值取本方视角） | ≤ BridgeBidder 同牌集实测基线，逐步收紧（目标 ≤ 基线 × 0.9） |
| `misbid_rate` | 与“规则清单确认的预期”不符的步数 / 总步数（通过黄金集子集即可，或人工标注子集） | ≤ 0.012 起步 → ≤ 0.008 |
| `auction_len_p95`、`degenerate` | 叫牌长度分布、异常长叫牌（> 24 叫）计数 | 监控 |

- 语料：固定种子生成 + 公开真实牌集（仅用其牌，不用其叫牌做预期），`packages/bridge-bench/corpus/<systemId>/*.pbn`；测试集与调参用的 train/held-out 划分固定（`corpus/splits.json`），防止调参过拟合。
- 门槛文件 `packages/bridge-bench/corpus/<systemId>/gate.json`：`{ "parLossMax": 5.78, "misbidRateMax": 0.012, "fallbackMax": 0 }`。**棘轮规则**：阈值只能收紧；上调必须在 PR 说明原因并经用户确认（PR 模板检查 + 评审）。历史记录写入文件 `ratchet.log`（谁、何时、旧值→新值、原因）。
- 阶段 1：`corpus-gate` 可先跑“无门禁模式”（输出指标不设阈）积累基线，但 `nomatch=0`/`illegal=0`/终止性从阶段 1 起即为硬门禁。

## 4. 外部对照（可选环境，不进默认 CI）

### 4.1 `bench-bridgebidder`（`../02-architecture.md` §4.2/4.4）
- **不随仓库分发 BridgeBidder 代码/测试数据**；由使用者本地（或 CI 可选 job）准备 Python 环境（`pip install` 其仓库，带版本号记录）。
- 命令行：`bridge-bench bench-bridgebidder --corpus <dir> --python <venv>/bin/python [--out report.json]`；对每副牌：相同 deal/dealer/vul/座位（国际标准方位），我们的引擎（同体系 2/1GF）对 BridgeBidder 的 `choose_bid`，逐副记录首叫差异与全序列差异。
- 输出：`{ systemVersion, bridgebidderVersion, deals, agreementRate, divergent: [{ deal, step, ours, theirs, context }], timing }`；比较**只作疑点清单**（人工归类：规则错 / 体系风格差异 / 其缺陷）；`hot` 差异可转为黄金集新用例（经确认为我们规则正确后）。
- 质量对照（阶段 2/3 的质量目标验证）：在同一固定 corpus 上分别用两套引擎跑自对弈（对手用同一模拟规则）并对 Par 计算 `par_loss`、`misbid_rate`、`undiscussed` 配对统计（pair 差值的均值/标准差与符号检验）；报告写入 `reports/`（不入库测试数据）。

### 4.2 `bench-redeal`（`../02-architecture.md` §2.1.1）
- 同约束两套发牌器各发 N 副（N 默认 5000）；只覆盖双方可共同表达的约束子集（HCP、suit length、shape 简单式、fixed cards/predeal）。
- 比较：各座位 HCP 均值/方差、各座位各花色长度分布（卡方检验/KS）、固定牌归属 100% 正确、分布总变差距离（阈值放报告不设硬门禁）；输出 JSON 报告。依赖 endplay/redeal 环境（可选，`bench:redeal` 在缺少 Python 依赖时 skip 并退出码 0 + 提示）。

## 5. 参数标定 `tune-engine`（D40）

- 对象：`EngineConfig` 中的可调参数（`softWeights.*`、`fastPath.fastThreshold/candidateFloor`、`arbitration.marginTrigger/minGainImps/gainStderrMultiplier/samplesPerCandidate`）。
- 方法：网格/坐标搜索 + 固定种子；每个候选配置在**训练集**（黄金集 + 固定种子语料子集）上跑：硬匹配率、软拟合触发率、仲裁触发率/推翻率/耗时、`nomatch`、`fallback`、`par_loss`、`misbid_rate`；在 **held-out** 集验证；目标函数多目标（约束 `nomatch=0`、最小化 `par_loss/misbid`，再最小化仲裁时间）；输出敏感度表 + 推荐默认值。
- 输出：`reports/tune-engine-<system>-<date>.json`（含参数网格、指标矩阵、推荐值、held-out 验证）；**人工确认后**改 `DEFAULT_ENGINE_CONFIG` 并写变更记录（不是脚本自动改代码）。
- 阶段 1：先用内置默认跑通，采集分布（`expect` 里记录 `hard/soft/arbitrated/fallback` 比例），不提前调参；阶段 2 规则铺开后跑第一轮标定。

## 6. CI 分层与命令

| 层 | 触发 | 内容 | 预算 |
| --- | --- | --- | --- |
| L1 PR（必过） | 每次 PR | `typecheck`（站点 + workspaces）；`workspace:test`（单测含属性测试抽样 200 例）；`packages-boundary` 导入扫描；`validate:systems --golden golden/smoke`（快速冒烟）；黄金集全量（若规则改动，`validate:systems`）；`bridge-bench analyze-systems --smt --fail-on error`（阶段 3 起） | ≤ 3 分钟 |
| L2 PR 可选/夜间 | 夜间 + 规则改动 | 属性测试 2000 例；变异测试（Stryker，核心包变异分数 ≥ 80%）；fuzz（随机体系/序列 500 次）；`corpus-gate` 全量；`bench-redeal`（若环境）；性能基准（`chooseBid p95`、`dealConstrained` 速率） | 不计 PR 阻塞 |
| L3 发布前（stg） | 发布阶段 1–4 | L1 全部 + 站点 `vitest` 全量 + Playwright E2E（站点已有 + 练习场新增）+ smoke + 迁移双路径 + `corpus-gate` 带门禁 + `bench-bridgebidder`（阶段 2/3 质量目标）+ 性能预算；**stg 验收后**才允许 prod | 见 05-release |
| L4 prod | 发布后 | 现有 smoke + 关键 E2E（练习场：访问/发牌/保存）；观察指标 | — |

**脚本映射**（根 `package.json` 新增）：
```
"workspace:typecheck": "npm run typecheck -ws --if-present"
"workspace:test": "npm run test -ws --if-present"
"validate:systems": "tsx packages/bridge-bench/src/cli.ts validate-systems"
"corpus:gate": "tsx packages/bridge-bench/src/cli.ts corpus-gate"
"bench:bridgebidder": "tsx packages/bridge-bench/src/cli.ts bench-bridgebidder"
"bench:redeal": "tsx packages/bridge-bench/src/cli.ts bench-redeal"
"tune:engine": "tsx packages/bridge-bench/src/cli.ts tune-engine"
"analyze:systems": "tsx packages/bridge-bench/src/cli.ts analyze-systems"
"test:mutation": "stryker run"
```

## 7. 快照、属性、变异、模糊（落点）

- **快照**：`CallDecision` 全字段快照（`packages/bridge-engine/tests/__snapshots__/`，覆盖至少 20 条黄金步骤）；`describe` 文案快照（L02）；`buildAdvicePrompt`/解析结果快照（L07）；`exportYaml` 稳定快照（L04）。更新快照必须 `-u` 后人工 review（PR 显示 diff）。
- **属性测试**（fast-check）：`bridge-core` 叫牌合法性与计分不变量；`bridge-constraints` toNnf/软分单调；`bridge-deal` 发牌正确性/确定性；`bridge-engine` 撤销重放一致、自对弈终止；`bridge-system` pattern 特异性与加载确定性。默认 2000 例（PR 抽样 200，夜间全量）。
- **变异测试**（Stryker + Vitest runner）：`bridge-core`、`bridge-constraints`、`bridge-deal`、`bridge-system`、`bridge-engine` 变异分数 ≥ 80%（阶段 1 从 core/constraints/deal 起步，engine 随黄金集铺开后纳入）；豁免项列 `.stryker` 报告并评审。
- **模糊**：随机 SystemDoc（结构合法但内容随机）+ 随机合法叫牌序列 → `loadSystem/chooseBid` 不崩、不出现非法叫品/无限循环；随机 `DealSpec` → 返回合法牌或 `DealUnsatisfiableError`。
- **E2E**：Playwright（站点现有 e2e 目录），新增场景见 P03 §10 与 `../04-testing.md`；使用固定测试库与种子；DD 计算在 E2E 中用已知牌例（可等待真实 Worker 或注入固定结果）避免 flaky。

## 8. 数据与许可

- 不拷贝 BridgeBidder 任何代码/测试数据/文档（其仓库无 LICENSE，默认保留权利）；只参考公开可读的类别与方法论，等价用例独立编写，来源字段标 `bridgebidder-category` 仅表示“类别对齐”。
- 用户提供的牌例需本人同意后入库（默认仅内部测试，不进公开仓库；如需进仓库，由用户确认）。
- 公开牌集语料仅用牌张分布（不附其叫牌作为预期）；若使用 PBN 文件注明来源与许可证。
- 迁移/既有测试保持不动；新增测试都在 `packages/*/tests`、`tests/practice/*`、`tests-e2e/practice*`。

## 9. 初始工作顺序（阶段 1 切片与验证对齐 D26）

1. `bridge-core`（含迁移）→ 单测 + 站点回归通过。
2. `bridge-constraints` → 单测/属性/小域穷举；站点不接入。
3. `bridge-deal` → 单测/属性/性能 + `deal-templates` 模板；发牌面板可用（自测）。
4. `bridge-system` + 2/1GF 规则清单（用户确认）→ `validateSystem` + 加载；`bridge-bench validate-systems --report` 骨架。
5. `bridge-engine` → 黄金集（从规则清单构造，逐片自测）→ `corpus-gate`（无门禁积累基线）。
6. `bridge-solver`（迁移现有 DDS 适配）→ 双明手面板。
7. 练习台页面 + 记录（IndexedDB / practice_sessions）+ 保存为牌局 + 白名单/登录开关 → E2E → **stg 验收**（05-release §2）。

每个切片完成的定义（D26）：对应单测 + 黄金例 + 相关 E2E 通过并记入 feature 迭代记录；未过门禁不进下一片。
