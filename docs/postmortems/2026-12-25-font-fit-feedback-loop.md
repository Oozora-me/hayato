# 2026-12-25 大字适配在鸿蒙微信形成字号反馈循环，牌桌显示巨幅空白

- 影响范围：HarmonyOS 微信（ArkWeb/XWeb）中启用系统/微信字体缩放的用户；其它 iOS/Android 正常
- 发现方式：用户反馈同学打开牌局为整块绿色空白；对比日志定位到鸿蒙设备且请求全部 200
- 严重程度：高（牌桌内容不可见，刷新仍复现）
- 关联提交 / 修复版本：引入 `c1feca4`，修复 `bc337aa`（v0）

## 时间线

- 2026-12-25 18:55 部署 `c1feca4`，新增移动端大字牌桌自适应（`is-font-fit`）。
- 22:17:58 鸿蒙设备（OpenHarmony 7.0 / ArkWeb）从轮次页 SPA 跳转到牌局；接口均 200。
- 22:18 用户收到同学截图：仅绿色牌桌背景、表格被异常拉长；OPPO/iOS 正常。
- 本地用 Playwright `text-size-adjust: 130%` 复现：`.bt-ranks` 计算字号 10000px，牌桌高度 164,138px。
- 修复并补充 E2E 回归，部署 `bc337aa`；线上冒烟 17/17、站点 E2E 5/5 通过。

## 根因

`BridgeTable` 的 `useEffect` 读取 `.bt-ranks` 的 `getComputedStyle().fontSize`，判断放大后写回 `--bt-rank-font` 作为行高。WebView 的字体缩放会对写入的字号再次乘倍率：

1. 读取计算字号（已含缩放）→ 写回 `--bt-rank-font`；
2. `ResizeObserver` 因布局变化再次触发 → 读取到更大的字号再写回；
3. 指数正反馈，直到浏览器上限 10000px；牌桌被撑成数万像素，四家手牌/角标被推出视口，只剩绿色背景。

## 修复

- 新增独立测量探针 `.bt-font-probe`（固定基础 cqw 字号，不受 `--bt-rank-font` 影响），用它的 `fontSize` 计算缩放倍率；
- 写入时反推缩放前字号：`cssFont = visual / zoom`，行高/间距使用视觉字号 `visual`；
- 同时观察探针尺寸变化，捕获运行期字号变化；
- E2E 增加 `text-size-adjust: 130%` 回归：断言 `is-font-fit`、字号在合理范围、牌桌高度正常、52 张牌无裁切。

## 为什么之前没有拦住

- 之前只测了 Android 最小字号（`minimumFontSize=20`）场景，没有测 WebView `textSizeAdjust/textZoom` 这种“计算字号会随写入字号二次放大”的路径；
- 缺乏对字号上限/牌桌高度异常的断言。

## 防回归动作

- 保留 E2E 回归用例（`tests-e2e/site.test.mjs`）；
- 牌桌自适应只通过独立探针测量，不再从被控制元素自身读回字号；
- 文档记录该约束到 `F-009` 与 `F-002`。

## 文档更新

- `docs/features/F-009-release-ux-accessibility.md`
- `docs/features/F-002-workbench-present.md`
- `docs/releases/v0.md`
