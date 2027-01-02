---
id: PD-001-16
title: D-001 · 16 发牌与叫牌对照汇总（v34，2027-01-02）
status: recorded
parent: D-001
created: 2027-01-02
last_updated: 2027-01-02
---

# D-001 · 发牌与叫牌对照汇总

当前结论：发牌在已跑的 Redeal 对照上达到同等分布，并且更快。练习台和 CLI 已补上 Redeal 的 Shape 代数、Hand 指标、单套 Evaluator、脚本生命周期、双明手和 SmartStack；脚本语言是 JavaScript，不运行 Python。叫牌在无敌手和有敌手两种场景下，固定 200、独立 200、验证 400 的正式配对都达到 `equalOrBetter`。六组都还不是 `superior`：损失差的 95% 置信区间仍跨过 0，平均损失也没有低到 BB 的 0.9 倍。

给同事看的白话说明在 `17-capability-brief.md`。下表里的「平均损失」是相对双明手 PAR 的 IMP，越低越好。「错叫率」是公开解释和实际手牌对不上的比例。「未讨论」是体系没有覆盖、只能兜底的叫品。「equalOrBetter」表示平均损失和错叫率都不高于 BridgeBidder，且未讨论为 0、没有因为没规则而 Pass。

`06-diff-report.md` 和 `10-capability-baseline.md` 仍是更早版本的记录，不以它们的旧数字为准。本文件的叫牌数字是 v34 的汇总。v36 补了超级接受续叫，正式六组对照仍以本表为准，直到重跑。

## 1. 叫牌：和 BridgeBidder 比了什么

同一副牌、同一局况、同一双明手表。指标是相对 PAR 的绝对 IMP 损失，越低越好。`equalOrBetter` 要求平均损失和错叫率都不高于 BB，未讨论为 0，且没有 Pass fallback。`superior` 还要求损失不超过 BB 的 0.9 倍、错叫率不超过 0.8 倍，并且两项差值的 95% 置信区间都在 0 以下。

错叫按公开解释对实际手牌的拟合度 `< 0.5` 计算。正式命令是 `npm run bench:bridgebidder`；无敌手加 `--no-opponent`，此时东西家一律 Pass。

| 牌集 | 场景 | 副数 | 我们的平均损失 | BB 平均损失 | 我们错叫率 | BB 错叫率 | 未讨论 我们/BB | equalOrBetter | superior |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| 固定 `flow-boards` | 有敌手 | 200 | 5.400 | 5.495 | 0.14% | 1.90% | 0 / 4 | 是 | 否 |
| 独立 `d34-independent-v1` | 有敌手 | 200 | 5.055 | 5.230 | 0 | 0.76% | 0 / 1 | 是 | 否 |
| 验证 `d34-validation-v1` | 有敌手 | 400 | 4.653 | 4.660 | 0.42% | 1.76% | 0 / 4 | 是 | 否 |
| 固定 `flow-boards` | 无敌手 | 200 | 6.600 | 6.640 | 0.22% | 1.34% | 0 / 2 | 是 | 否 |
| 独立 `d34-independent-v1` | 无敌手 | 200 | 5.940 | 5.945 | 0 | 0.72% | 0 / 1 | 是 | 否 |
| 验证 `d34-validation-v1` | 无敌手 | 400 | 6.088 | 6.228 | 0.56% | 1.52% | 0 / 0 | 是 | 否 |

损失差 95% CI：

| 牌集 | 场景 | 损失差 95% CI |
| --- | --- | --- |
| 固定 200 | 有敌手 | [-0.550, 0.345] |
| 独立 200 | 有敌手 | [-0.670, 0.300] |
| 验证 400 | 有敌手 | [-0.320, 0.280] |
| 固定 200 | 无敌手 | [-0.350, 0.250] |
| 独立 200 | 无敌手 | [-0.280, 0.285] |
| 验证 400 | 无敌手 | [-0.393, 0.107] |

三组都不是盲测：调规则时已经看过这些牌。阶段 2 的“不弱于”按上表成立。阶段 3 的“显著优于”还不成立。

### 叫牌还用了哪些测试集

| 测试集 | 数量 | 测什么 | 当前结果 |
| --- | ---: | --- | --- |
| BridgeBidder 配对 | 200 + 200 + 400，无敌手和有敌手各一遍 | 同牌同局况同 DDS，比 PAR 损失、错叫率、未讨论 | 六组 `equalOrBetter`，六组都不是 `superior` |
| 引擎单测 | 270 项 | 续叫、合法性、推断、竞争家族、D34 续叫缺口 | 通过 |
| 体系单测 | 37 项 | 规则加载、13+、合法性、生成器 | 通过 |

单步语料通过率不能代替整副牌对照。本表以配对结果为准。

## 2. 发牌：和 Redeal 比了什么

| 测试集 | 数量 | 对照 | 结果 |
| --- | ---: | --- | --- |
| 南家 15–17 均型，HCP | 5000 副 | Redeal 同约束 | 理论总数一致：30897212184；点力和牌型卡方通过 |
| 南家 7xxx，20–22 点 | 5000 副 | Redeal 同约束 | 理论总数一致：46258656；卡方通过 |
| 南家 `(54)xx`，控制数 5–6，且北家有 ♠A | 5000 副 | Redeal 同约束 | 理论总数一致：1573766535；卡方通过 |
| 双明手过滤 | 75 副候选，1500 格 | endplay | 墩数和接受结果一致；其中 6 副满足南家黑桃至少 10 墩 |

这三组各 5000 副是目前和 Redeal 做了同约束实测的分布对照。我们的生成时间分别是 188 / 174 / 277 ms，Redeal 是 1990 / 1589 / 540 ms。更快不等于分布更好；分布结论来自总数一致和卡方通过。

发牌自己的单测：deal 包 30 项，约束 21 项，练习条件 13 项。覆盖种子复现、约束满足、Shape、SmartStack、CLI、`dd_all_tricks`、PAR、Redeal 手牌指标和单套 QP/输张。

练习台现在可选：HCP、控制数、顶三张、QP、输张、新输张、打牌赢墩、畸形度、l1–l4、套质量、挡张、关键张、单套 HCP/QP/输张、半均型、自定义权重，以及第二指标。牌型框支持 `balanced` / `semibalanced` / `+` / `-` / T/J/Q/K。高级筛选有 `initial` / `accept` / `do` / `final`。CLI 有 `-n`、`-N/-E/-S/-W`、`--accept`、`--initial/--do/--final`、`--only`、`--max`、`--format=long|pbn`、`--dd`。

和 Redeal 仍不相同的地方：脚本是 JavaScript，不运行 Python；没有 tkinter 窗口，练习台是网页入口；Redeal 库里的 `imps` / `matchpoints` 计分函数没有单独做成发牌条件。SmartStack 在发牌时按条件自动启用。

本机 3102 练习台用种子 `qp-ui-check`、南家 QP ≥ 8 实发成功，南家手牌 QP 为 8，并与 CLI 同种子结果一致。有敌手模式用同一条件再次发牌成功。

## 3. 复现命令

```bash
npm run bench:redeal
npm run bench:bridgebidder -- --out tmp/official-fixed-with.json --summary
npm run bench:bridgebidder -- --holdout --out tmp/official-holdout-with.json --summary
npm run bench:bridgebidder -- --fresh --out tmp/official-fresh-with.json --summary
npm run bench:bridgebidder -- --no-opponent --out tmp/official-fixed-noopp.json --summary
npm run bench:bridgebidder -- --no-opponent --holdout --out tmp/official-holdout-noopp.json --summary
npm run bench:bridgebidder -- --no-opponent --fresh --out tmp/official-fresh-noopp.json --summary
```

正式命令在 `scripts/bench-bridgebidder.ts` 和 `scripts/bench-redeal.ts`。落后牌明细用 `scripts/bench-gaps.ts`。`tmp/` 只放调规则时的草稿，不入库。
