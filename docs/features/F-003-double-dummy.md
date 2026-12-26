---
id: F-003
title: 双明手分析、候选牌推演与假设定约
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/lib/core/dd.ts
  - src/lib/core/candidates.ts
  - src/lib/core/analysis-mode.ts
  - src/lib/core/assumed-contract.ts
  - src/lib/client/dd-client.ts
  - src/lib/client/dd-cache.ts
  - src/lib/client/use-board-dd.ts
  - src/lib/client/use-candidate-results.ts
  - src/workers/dd.worker.ts
  - src/components/board/dd-panel.tsx
  - src/components/board/hand-mask-menu.tsx
tests:
  - tests/candidates.test.ts
  - tests/assumed-contract.test.ts
  - tests-e2e/workbench.test.mjs
related_decisions: []
---

# F-003 双明手分析、候选牌推演与假设定约

## 背景与问题
复盘/教学需要知道四家明手时的最优定约（Par）、每张可出牌的双明手结果，并能直接按某个假设定约开始推演，而不必先补齐叫牌。

## 目标与非目标
- 目标：浏览器内离线求解；4×5 定约墩数表；Par 与最佳定约；候选牌 ±墩徽标；点表格按假设定约开始推演；遮挡手牌时隐藏所有双明手结果。
- 非目标：不做服务端批量预计算/数据库级 DD 分析。

## 实现说明
- **求解**：`bridge-dds` WASM 在 Web Worker 串行队列运行；每副首次约 1–3 秒；缓存键含定约与四手牌，存 localStorage（`hayato.dd.cache.v2`（旧键 `bridgedeck.dd.cache.v2` 首次读取时自动迁移），上限 4000 条 LRU）。
- **4×5 表**：列=庄家座位（N/E/S/W），行=阶数，值=NS 可赢墩；Par 以表格信息展示。点击任意格子生成 `AssumedContract`（阶数由墩数推导 `level = clamp(tricks-6, 1, 7)`，庄家为列，首攻=庄家左手），通过 `applyAssumedContract` 清空旧出牌/结果/得分并在本页临时推演，顶部 chip 与「恢复原定约」可还原，不修改/导出原牌局。
- **候选牌**：分析模式下调用 `useCandidateResults` 对当前出牌者每张合法牌求解，显示 ±墩徽标与标题说明；实战模式可开提示但不可点。
- **遮挡**：按座位 N/E/S/W 遮挡手牌（牌背占位、隐藏 HCP/候选徽标）；任意一家遮挡时 `DdPanel` 隐藏并暂停求解、工作台/投屏结果开关禁用、`AnalysisStatus` 提示取消后恢复；全局 `localStorage('bd-masked-seats')` 跨牌局保留。
- **状态提示**：`AnalysisStatus` 展示计算中/完成/失败/遮挡/缺少定约等状态。

## 边界与错误处理
- Worker 不可用/求解失败时展示错误，不阻塞手牌显示。
- 没有定约（Pass Out/未叫牌）时分析模式给出缺失定约提示，但仍可点 4×5 表选择假设定约。
- `bridge-dds` 的浏览器构建通过 Turbopack alias 替换 Node 内置模块（`src/lib/client/browser-module-stub.ts`）。

## 验收标准
- 双明手结果与 DDS 结果一致；候选牌徽标只在轮到出牌座位显示；点击 4×5 表格能进入对应假设定约首攻分析。
- 遮挡任意座位时全站无任何双明手结果泄露，取消遮挡后恢复原状态。

## 测试与验证
`tests/candidates.test.ts`、`tests/assumed-contract.test.ts`；`tests-e2e/workbench.test.mjs` 覆盖候选牌、遮挡隐藏、点击假设定约等；线上实测通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 | 初始双明手 DDS 与候选牌 | 单测 |
| 2026-12-24 | v0 | a89e04f | 按座位遮挡手牌 | E2E |
| 2026-12-24 | v0 | 85422f4 | 任意遮挡时隐藏全部双明手结果 | E2E |
| 2026-12-25 | v0 | c1feca4 | 4×5 表格点击假设定约开始出牌分析 | 单测/E2E |
| 2026-12-26 | v1.1 | 见 releases/v1.1.md | 双明手缓存键改为 `hayato.dd.cache.v2`，自动迁移旧 `bridgedeck.dd.cache.v2` | 单测 `tests/dd-cache.test.ts` |
