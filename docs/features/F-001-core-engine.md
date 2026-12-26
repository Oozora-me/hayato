---
id: F-001
title: 核心牌谱引擎（PBN / 叫牌 / 计分 / 牌局模型）
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/lib/core/pbn.ts
  - src/lib/core/serialize.ts
  - src/lib/core/cards.ts
  - src/lib/core/types.ts
  - src/lib/core/auction.ts
  - src/lib/core/board.ts
  - src/lib/core/scoring.ts
  - src/lib/core/play-line.ts
  - src/lib/core/play-record.ts
  - src/lib/core/meta.ts
tests:
  - tests/pbn.test.ts
  - tests/cards.test.ts
  - tests/auction-scoring.test.ts
  - tests/play-line.test.ts
related_decisions: []
---

# F-001 核心牌谱引擎

## 背景与问题
桥牌数据来自标准 PBN 文件，需在浏览器（牌桌/编辑器/本地库）和服务端（导入/导出/摘要）共用一套无损解析与计算逻辑，避免前后端规则不一致。

## 目标与非目标
- 目标：解析/序列化 PBN 2.1；支持叫牌合法性、定约/庄家/结果推导、计分、出牌线与首攻推导。
- 非目标：不连接真实赛事实时比分；不做完整规则裁判（如复杂判罚）。

## 实现说明
- **PBN**：标签、`Auction`、`Play`、`=n=` 注释、`[Note]`、NAG、`!`/`?` 后缀、`^I/^R`、`{内联注释}`、`;` 行注释、`-` 占位、`*` 结束符；支持多副牌文件；缺省 `Dealer`/`Vulnerable` 按 16 副循环推导。
- **牌张**：`RANKS` 以 `T` 表示 10；按花色排序；HCP 与张数统计；花色符号与颜色。
- **叫牌**：叫品序列解析/格式化、合法性校验、Pass/X/XX、`deriveContract`、`auctionStart`。
- **牌局**：`resolveContract`、`resolveResult`、`resolveScore`、`defaultPlayStart`（无 Play 时根据定约庄家推导首攻=庄家左手；无法确定退化为发牌方左手）。
- **计分**：定约/加倍/局况计算 NS 得分、成宕墩数与展示文本（`formatScore` / `formatNsScore` / `formatDelta`）。
- **出牌线**：`buildPlayLine` 推导每一张的座位、合法牌、当前墩与已完成墩计分；`playSeats` 用于投屏/回合视图。

## 边界与错误处理
- 非法 PBN 尽量降级解析并保留原文；`toVoid` 容忍缺门。
- 缺省庄家/首攻：优先 PBN 标签（`Declarer`、`Play "E"`），其次叫牌推导，最后发牌方左手；有 `Play` 标签时以标签为准。
- 解析出错不应导致页面崩溃；调用方（`parseBoard`）有 fallback。

## 验收标准
- 标准 PBN 往返解析/序列化不丢标签、注释与叫牌/打牌记录。
- 同一副牌在页面、导入器、导出接口得到的定约/结果/得分一致。

## 测试与验证
`tests/pbn.test.ts`（含首攻推导 4 例）、`tests/cards.test.ts`、`tests/auction-scoring.test.ts`、`tests/play-line.test.ts`、`tests/analysis-mode.test.ts`；全量单测通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 | 初始 PBN 解析/序列化/计分 | 单测 |
| 2026-12-24 | v0 | 9b1dab4 | 修复无 Play/Declarer 标签时首攻按叫牌推导 | 单测 + 页面验证 |
| 2026-12-24 | v0 | 6305d5a | T 表示 10 等细节统一 | 单测 |
