---
id: F-004
title: 牌局编辑器（牌型与叫牌）
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/components/board/board-editor.tsx
  - src/components/board/board-workbench.tsx
  - src/lib/core/pbn.ts
tests:
  - tests-e2e/workbench.test.mjs
related_decisions: []
---

# F-004 牌局编辑器

## 背景与问题
牌谱常缺叫牌或需要修正牌型，直接改 PBN 文本容易出错且会与原打牌记录冲突；需要一个聚焦的可视化编辑面板。

## 目标与非目标
- 目标：可视化改牌型（逐张点选、粘贴 Deal、随机发牌）和叫牌（叫牌卡、合法性校验）；保存为本地演示并可导出 PBN。
- 非目标：不在本页直接编辑原始打牌记录和标签（避免两个数据源冲突）；不直接写回牌局库（除后台入口的保存演示流程外，编辑只留在当前页草稿）。

## 实现说明
- 编辑器只保留「牌型」「叫牌」两个页签；叫牌区内部滚动，出价面板（含 Pass/X/XX）固定底部。
- 每次编辑生成 `EditOverlay{pbn, summary}` 本地演示覆盖，顶部显示「本地演示」与「还原」；不修改原始 PBN 数据库内容；可复制/下载导出。
- 改牌型或叫牌后清理冲突的 `Contract/Declarer/Result` 等摘要字段；改牌型清空失效旧出牌记录；编辑叫牌时清除冲突标签。
- 无 Play 记录/首攻时，按「庄家左手」同步推导首攻（`defaultPlayStart` / `applyAssumedContract`）；保存演示后重进页面仍能正确开始。
- 后台 `/admin` 的编辑入口可带 `?edit=1`，以 `initialEditing` / `canEdit` 控制权限。

## 边界与错误处理
- 非法/不完整发牌给出提示，不允许保存无效草稿。
- 管理员与本地演示的区别清晰展示；未保存离开有文字说明。

## 验收标准
- 修改庄家/定约后首攻与牌桌显示一致；编辑后不影响原始标签与实战记录。
- Pass/X/XX 在滚动与移动端始终可点；保存/还原/导出可用。

## 测试与验证
`tests-e2e/workbench.test.mjs` 覆盖编辑面板、保存演示、叫牌编辑与首攻；单测覆盖 PBN/首攻逻辑。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 / fd539b7 | 初始编辑器与本地演示保存 | 手测 |
| 2026-12-24 | v0 | aa20d6e | 精简为牌型/叫牌，避免与打牌/标签冲突 | E2E |
| 2026-12-24 | v0 | fc70e6d / ee8c852 / 9b1dab4 | 叫牌面板固定底部、首攻随庄家同步 | E2E |
