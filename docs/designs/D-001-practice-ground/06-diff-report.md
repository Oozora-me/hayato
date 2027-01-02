---
id: PD-001-06
title: D-001 · 与 BridgeBidder / Redeal 差异报告（2026-12-31 实测版）
status: recorded
parent: D-001
created: 2026-12-31
last_updated: 2026-12-31
---

# D-001 · 与 BridgeBidder / Redeal 差异报告

> 结论先行（R4 / 体系 v21，2026-12-31 23:50）：**hayato 叫牌引擎跑 BridgeBidder 557 个回归场景通过 298/557（53.5%，默认约定叫口径；全约定叫开启 310/557 = 55.7%），fallback 277（49.7%）**。已从 R1 的 34.6% 提到 53.5%，但仍明显低于“≥80%”的目标，也还没有证据说优于 BridgeBidder；发牌器仍未与 Redeal 实测对拍。以本报告为准。

## 1. 测试口径与可复现性

- 对照仓库：`eyalbenzvi/BridgeBidder` 临时克隆到 `/tmp/bridgebidder-check`（commit `84d2019`，仓库无 LICENSE 文件；**未把其任何 YAML/测试文件复制进 hayato 仓库**，只在本机做聚合统计与运行对照）。
- 对拍方法：用 Ruby stdlib YAML 把 `tests/data/*.yaml` 转成 JSON，再用 `tmp/bb-compare.ts` 调用 hayato 当前内置 `two-over-one-gf` 体系（v6：31 主状态 + 3 共享状态、216 条规则、13 项约定叫、默认启用 8 项）跑 `chooseBid`，把输出叫品与该场景 `expect.call` / `expect.calls` 接受集比较。同场景只取确定性调用，不开启仲裁（我方尚未接入仲裁）。
- 未能执行的部分：
  - **BridgeBidder 自身 pytest 基线没有跑**：本机 Python 缺 `pydantic / PyYAML / pytest`，临时 `pip install` 在当前网络下超时，已中止。因此 34.6% 是“我方跑它的数据”，不是“它的通过率 vs 我方通过率”的同环境对照。
  - **Redeal 没有跑**：`git clone anntzer/redeal` 在当前网络下超时，`redeal` 也未安装；`bench:redeal` 尚未实现。Redeal 部分只能给 README/API 级差异，**没有性能、分布、接受率等任何实测数字**，不做“≥ Redeal”的宣称。

## 2. 我方跑 BridgeBidder 回归集的实测结果

总计 **557** 个场景（仓库 README 写的 179 已过时；当前 `tests/data/*.yaml` 实际 17 个文件、557 个顶层场景）：

| 指标 | R1/R2（v6） | R3（v17） |
| --- | --- | --- |
| 场景总数 | 557 | 557 |
| 叫品命中接受集（默认约定叫） | 193（34.6%） | **298（53.5%）** |
| 叫品命中接受集（全约定叫开启） | — | **310（55.7%）** |
| fallback（Pass 兜底） | 417（74.9%） | **277（49.7%）**（全开 262） |
| 抛错 / 崩溃 | 0 | **0** |
| 体系规模 | 31+3 状态 / 216 规则 | **173 主状态 + 6 共享状态 / 876 规则**（v21；另有 22 个续叫状态在 R4 加入） |
| 我方黄金集 | 6 样例 / 34 步（hard 14 / fallback 20） | 6 样例 / 40 步（hard 20 / fallback 20） |

分类通过率（R3 默认口径；括号为 R1/R2）：

| 场景文件 | 通过/总数 | 通过率 |
| --- | --- | --- |
| openings | 25/31 | 81%（不变） |
| responses_major | 15/20 | 75%（全开 19/20） |
| responses_minor | 8/12 | 67%（原 58%） |
| nt_structure | 29/31 | **94%**（原 39%） |
| rebids | 20/31 | 65%（原 35%） |
| weak_two_responses | 4/5 | 80%（原 20%） |
| competitive | 26/30 | **87%**（原 13%） |
| support_double | 12/14 | **86%**（原 29%） |
| slam_rkc | 3/8 | 38%（原 0/8） |
| harvested | 62/121 | 51%（原 33%） |
| blind_review_2468 / 31337 / 4242 / 7777 / 8080 / 9001 | 12/39、16/29、10/36、20/64、8/20、26/60 | 28%–55% |
| fallback | 4/6 | 67% |

R3 做了什么（v17，151 状态 / 812 规则）：
- 1NT/2NT/2♣ 完整结构（Stayman / 转移 / 3NT / 定量 4NT / 转移后续 / 超级接受 / 2♣ 强开叫 2♦ 等待与 2NT 再叫）；
- 弱二（2D/2H/2S 拆分）应叫：加叫 / 新花逼叫 / 2NT Ogust 问叫与后续；
- 竞争体系：一/二/三/四阶争叫与弱跳争叫、技术性加倍、负加倍、扣叫限制性加叫、应叫人新花/1NT/加叫、争叫同伴（advancer）、平衡叫、支持性加倍/支持性再红心、1NT 被争叫后的处理；
- 再叫延续：开叫人 2/1 后第二套/加叫同伴/2NT，应叫人逆叫与第二套后续，1D/1C 应叫 5 张高花优先，邀请接受；
- RKCB 改为 1430（新增 `keycards` 评估器：4 A + 将牌 K），补 Jacoby 2NT 单缺答叫与后续；Splinter 优先级与 1♠-4♥/1♥-4♠ 补齐。

剩余失败原因（新一轮前 25 条样本）：
- blind_review_* 的深局：四/五阶竞叫、被加倍的扣叫、1NT 被加倍后逃叫、18-19 点再叫等长尾场景；
- 2/1 边界（10-11 点 6 张好套应叫 2D 而非 1NT）；
- 高度特定的约定叫后续（如 2♣-2♦-2H-3H-4NT-5D 后定约落点）；
- 大部分仍是 `got P (fallback)`，说明规则覆盖仍远未到“每场景有定义”。

### 2.1 我们的 2/1GF 与 BridgeBidder 是同一个体系/超集吗？

**都不是。** 我们是独立从零写的 2/1GF 规则森林（JSON：状态 pattern + 规则树 + 共享子树），没有复制 BridgeBidder 的 YAML（其仓库无 LICENSE，未拷入任何文件），双方只在“标准 2/1GF 常识”和特性设计上同向：
- **规模**：BridgeBidder 261 contexts / 1506 条规则；我们 v21 为 173 主状态 + 6 共享状态 / 876 条规则（其中约 42 条是 R4 补的续叫状态）。
- **不是超集**：用它的 557 个场景跑我们只通过 53.5%（默认）/ 55.7%（全约定叫开启），约 44% 的场景我们给不出同一答案或走了 fallback；例如 2/1 边界（10-11 点 6 张好套是否 2/1）、部分平衡叫/四-五阶竞叫、特定 RKCB 后续定约落点仍不同。
- **默认开关口径不同**：按其场景推断，Jacoby 2NT、RKCB、Ogust、Splinter 等在 BridgeBidder 侧默认可用；而按需求我们把 Splinter / Jacoby 2NT / Ogust / 双路重询 / RKCB 设为**默认关闭**（8 项基础约定叫开启），Support Double 直接内置在竞争规则中，没有单独开关项。
- **部分约定叫实现是简化版**：Ogust 用 HCP 6-10 + top3 近似套质量，双路重询只做了 2♣/2♦ 两条主干，RKCB 用 4 A + 将牌 K 的 1430 并在部分路径做了定约落点启发式，不是 BridgeBidder 那套完整实现。
- **哪些是“同向对齐”**：RKCB 问叫答叫 1430 映射（5♣=1/4、5♦=0/3、5♥=2 无 Q、5♠=2 有 Q）、when/requires 分离、导出 denies、establishes、Alert、解释与选择同源。

## 3. 与 BridgeBidder 的能力差异矩阵

| 能力 | BridgeBidder（commit 84d2019） | hayato 当前 | 判断 |
| --- | --- | --- | --- |
| 体系规模 | 体系 YAML 551 KB；**261 个 context、1506 条规则** | **173 主状态 + 6 共享状态、876 条规则**（v21） | 规则数约差 1.7 倍，是最核心差距；而且**不是 BridgeBidder 的复制/超集**（见第 2 节末尾） |
| 约定叫覆盖 | 开叫/应叫/再叫/竞争/Support Double/满贯 RKC 等场景齐全 | 13 项：Stayman、转移、逼叫 1NT、2/1、弱二、强 2♣、阻击、负加倍默认开；Splinter、Jacoby 2NT、Ogust、双路重询、RKCB 默认关 | 覆盖面不够，尤其竞争与满贯 |
| when / requires 分离 | 有 | 有 | 对齐 |
| 软拟合（soft fit） | 有，快速路径 + 阈值 | 有 `scoreSoft` / soft 模式逻辑，默认配置存在 | 有雏形，缺调参与覆盖率验证 |
| 模拟仲裁 | 有（采样 + rollout + IMP 比较） | **未接入主流程**（仅有配置与占位分支） | 落后 |
| 派生 denies | 有 | 有 derivedDenies 字段与生成逻辑 | 基本对齐，缺独立验证集 |
| establishes / Alert | 有 | 有 | 对齐 |
| 解释与决策同源 | 有 | 有（explain/choose 同源） | 对齐 |
| 回归场景 | **557 个 YAML 场景** | **6 个黄金样例**（40 步，fallback 20）；对拍通过率 53.9%（R3） | 黄金集仍太小；对拍从 34.6%→53.9% |
| corpus gate / 盲审 / 调参 | 有 `test_corpus_gate.py`、`tools/adjudicate.py`、`blind_review.py`、`harvest.py`、`regret.py`、`tune.py` | **全部未实现** | 落后 |
| 属性 / 快照 / 性能测试 | `test_property.py`、`test_snapshots.py`（22 个解释快照）、`test_performance.py`、`test_sampler.py` | 无属性测试、无快照、无性能预算测试 | 落后 |
| 测试功能总数 | 12 个测试文件、100 个测试函数（含参数化 557 场景） | workspace 78 例 + 站点 170 例 + E2E 6 例 | 量级差很多 |
| Web 产品化 | CLI / Python 库为主 | 练习台、体系库、规则森林图、约定叫开关（体系页 + 本局覆盖）、叫牌预校验、双明手小眼睛、保存记录/牌局 | hayato 的产品化与交互是相对优势，但不能替代引擎质量 |

## 4. 与 Redeal 的差异矩阵（未实测，仅 README/API 级）

| 能力 | Redeal（README 描述） | hayato `@hayato/bridge-deal` 当前 | 差异 |
| --- | --- | --- | --- |
| 约束表达 | 任意 Python `accept(deal)` 函数，可写任意逻辑；`predeal` 固定牌；`Deal.prepare()` 程序化调用 | 类型化约束 DSL：`hcp / suitLength / shape / holds / eval / and / or / not / ref / seat`；`DealSpec` 支持 `seats / predeal / fixedCards / seed / maxAttempts / accept` | 我们的 DSL 对 UI/校验更友好，但表达力弱于任意 Python 脚本（无沙箱脚本能力） |
| Shape 代数 | `Shape("(4333)") + Shape("(4432)")`；支持 `-` 差集（如 `Shape("(54)xx") - Shape("(54)(40)")`）、`T/J/Q/K` | 支持括号无序、x 通配、多个 pattern 用 `|` 组成 or；**不支持差集、集合加法表达式** | 弱于 Redeal |
| Evaluator | `Evaluator(4,3,2,1)`、`Evaluator(2,1)` 等向量加法 | 内置 13 个评估器（hcp/controls/quickTricks/ltc/top3/aces/distPoints/lengthPoints/ruleOf20/15/26/totalPoints/suitHcp），可注册自定义 | 内置更全，但缺 `top3(suit)` 这种按花色的便捷表达 |
| SmartStack 加速 | 支持（单座位、Shape + 向量评估器范围；稀有牌型快很多） | **未实现**，仅拒绝采样 | 稀有条件下性能会明显落后 |
| 双明手过滤 | 内置 DDS 调用（`dd_tricks` / `dd_score` / `dd_all_tricks`） | `bridge-solver` 独立存在，但 `bridge-deal` **未接 DD 过滤** | 落后 |
| 不可满足解释 | 输出 tries 数；无结构化冲突解释 | `DealUnsatisfiableError` + `explainDealFailure` 提示 | 相对优势 |
| 可复现 | 未确认（README 未提 seed）；依赖随机 | `mulberry32` 种子 fork，同 seed 同牌；E2E 已验证 | 相对优势 |
| 互操作 | 自带 GUI、命令行、Pypy 支持 | 无 GUI/CLI（有 workspace 包与站点练习台）；无 Pypy | 形态不同 |
| 实测对照 | **未跑**（网络/依赖问题） | `bench:redeal` 未实现 | 无任何数字证据，不能声称 ≥ Redeal |

## 5. 要达到“比 BridgeBidder 更好、发牌 ≥ Redeal”还差什么

优先级从高到低（每项都必须有可量化验收）：

1. **先建立可复现的基准环境**：为 BridgeBidder 建独立 venv 跑通其 pytest 作为基线；用同一批场景/牌局跑双方，输出逐场景差异清单（不是只报总数）。当前 34.6% 只能作为我方基线，不是最终对比。
2. **补齐体系规则（最大差距）**：目标先把 557 场景通过率从 34.6% 提到 ≥ 80%，再谈超越；优先补竞争叫牌（加倍/扣叫/竞叫）、Support Double、满贯与 RKCB 后续、2/1 应叫优先级（5-5 高花、4 张支持 vs 顺叫、1NT 与 2/1 边界）。
3. **把 fallback 当成缺陷指标**：557 场景 fallback 417（74.9%）→ 先降到 <5%，同步扩展黄金集（目前仅 6 例，必须按规则清单补到“每规则至少 1 正 1 反”）。
4. **补齐引擎高级层**：模拟仲裁接入 `chooseBid`（需要 solver/sampler 注入与性能预算）、软拟合默认参数由 `tune-engine` 调出、派生 denies 回归测试。
5. **补齐验证基建**：corpus-gate（par 损失/未讨论/错叫率）、属性测试、解释快照、性能预算、覆盖率门禁；这层 BridgeBidder 已有，我们不能空着。
6. **Redeal 对照**：先装 `redeal`，实现 `bench:redeal`（同约束/同 seed 接受率、HCP 与长度分布卡方、tries 分布），再做 SmartStack 与 DD 过滤；**没跑出数字前不写“≥ Redeal”**。

## 6. 评审结论

- **BridgeBidder 对比**：产品化（练习台/体系可视化/本局约定叫覆盖/预叫校验/双明手开关）是我们的优势；**叫牌质量仍落后**（R1 34.6% → R4 53.5%，fallback 74.9% → 49.7%），离“优于它”还有明显差距，但趋势在追；且体系是我们独立写的，不是 BridgeBidder 的超集。
- **Redeal 对比**：**尚未实测**，仅从能力清单看我们在 SmartStack、集合运算、DD 过滤、任意脚本方面落后；在可复现种子、不可满足解释、UI 约束编辑器方面有相对优势。
- 下一步不应继续堆 UI；先按第 5 节把基准环境、规则覆盖率与 fallback 率打下来。
