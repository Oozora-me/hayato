---
id: PD-001-18
title: D-001 · 18 发牌能力
status: recorded
parent: D-001
created: 2027-01-02
last_updated: 2027-01-02
---

# 发牌能力

这份文档只讲发牌。叫牌见 `19-bid-capability.md`。对照数字来自 2027-01-02 的实测，汇总表也在 `16-bench-report.md`。

## 现在能做什么

练习台和 CLI 都可以按条件发牌。条件覆盖点力、花色张数、牌型、必含牌、控制数、顶三张、QP、输张、新输张、打牌赢墩、畸形度、l1–l4、套质量、挡张、关键张、单套 HCP/QP/输张、半均型、自定义权重，以及第二指标。牌型框支持 `balanced` / `semibalanced` / `+` / `-` / T/J/Q/K。

高级筛选可以写 JavaScript 的 `initial` / `accept` / `do` / `final`，也可以要求双明手墩数。脚本语言是 JavaScript。Redeal 的 Python 脚本不在范围内。

CLI 是 `scripts/deal.ts`，支持 `-n`、`-N/-E/-S/-W`、`--accept`、`--script`、`--dd`、`--format`（ndjson/compact/long/pbn）、`--only`、`--initial/--do/--final`、`--max`。种子可以复现同一副牌。

和 Redeal 仍不相同的地方：

- 脚本是 JavaScript，不运行 Python。
- 没有 tkinter 窗口。练习台是网页入口。
- Redeal 库里的 `imps` / `matchpoints` 计分函数没有单独做成发牌条件。
- SmartStack 在发牌时按条件自动启用。

## 测了什么

和 Redeal 做了三组同约束对照，每组 5000 副：

| 条件 | 结果 |
| --- | --- |
| 南家 15–17 点均型 | 理论总数一致：30897212184；点力和牌型卡方通过 |
| 南家 7 张以上黑桃，20–22 点 | 理论总数一致：46258656；卡方通过 |
| 南家 5-4 高花、控制数 5–6，且北家有黑桃 A | 理论总数一致：1573766535；卡方通过 |

这三组是按条件随机生成的，不是固定牌谱。总数一致表示满足条件的牌有多少副两边一样。卡方通过表示点力和牌型的分布没有明显偏差。

另外用 75 副候选牌核对了 1500 格双明手，和 endplay 一致。其中 6 副满足南家黑桃至少 10 墩。

发牌自己的单测：deal 包、约束包、练习条件测试。覆盖种子复现、约束满足、Shape、SmartStack、CLI、`dd_all_tricks`、PAR、Redeal 手牌指标和单套 QP/输张。

本机练习台用种子 `qp-ui-check`、南家 QP ≥ 8 实发成功，南家手牌 QP 为 8，并与 CLI 同种子结果一致。

## 怎么复现

```bash
npm run bench:redeal
node --import tsx scripts/deal.ts -n 1 --seed qp-ui-check -S "qp>=8"
```

可复现的对照命令在 `scripts/`。`tmp/` 只放当次调试草稿和输出，不入库。

## 后续更新怎么保持稳健

改发牌条件、脚本或 CLI 时，先补失败测试，再改实现。提交前跑 `npm run typecheck` 和 `npm test`。发牌包测试在 `packages/bridge-deal` 和 `packages/bridge-constraints` 里跑 `npm test`。分布结论以 `npm run bench:redeal` 的同约束对照为准。练习台交互改动后，用 `E2E_BASE_URL=http://127.0.0.1:3102 npm run e2e` 核对发牌、收起设置和同种子复现。
