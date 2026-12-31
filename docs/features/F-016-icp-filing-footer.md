---
id: F-016
title: 备案号页脚（oozora.top 全域）
status: released
introduced: v1.3
last_updated: 2026-12-31
code:
  - src/components/site-chrome.tsx
tests:
  - tests-e2e/site.test.mjs
related_decisions: []
---

# F-016 备案号页脚（oozora.top 全域）

## 背景与问题
`oozora.top` 域名已完成 ICP 备案（皖ICP备2025094591号-2），需要在域名下所有对外页面展示备案号并链接至工信部备案系统。

## 目标与非目标
- 目标：`oozora.top`（首页、404、桥牌笔记 `/md/`）、`/simple-bridge-presentation/` 以及 `hayato.oozora.top` 全站页脚统一展示备案号。
- 非目标：不改动页面主体布局与交互；不引入脚本。

## 实现说明
- 统一文案：`皖ICP备2025094591号-2`，链接 `https://beian.miit.gov.cn/`（新窗口打开，`rel="noreferrer"`），元素带 `data-beian` 便于回归检查。
- Hayato：`SiteFooter` 底栏右端放置备案链接，所有使用 `(site)` 布局的页面（含管理后台、牌局工作台）均展示。页脚按语义重新分组：底栏居中显示 `皖ICP备2025094591号-2 | © 年份 Hayato · 桥牌牌谱工作台`（移动端底部多留出空间避开右下悬浮按钮）；「牌谱来源 / 双明手引擎 / 技术栈」作为站点说明列在品牌描述下方；探索列移除写死的 2026 USBC 两个赛事链接；更新日志入口保留在 Oozora 列，打赏入口不再放页脚。
- Oozora：`index.html` 页脚链接区、`404.html` 底部居中固定备案条、`md/index.js` 的 `appendCredit()` 文章页脚追加。
- Simple Bridge Presentation：`src/App.vue` 工具栏副标题追加备案链接（不改变一屏布局与缩放计算）。

## 验收标准
- 上述站点所有页面可见备案号，链接指向 `https://beian.miit.gov.cn/`。
- 移动端与桌面端不遮挡主要内容；Hayato 页脚换行正常，底栏仅版权与备案两项。

## 测试与验证
`tests-e2e/site.test.mjs` 校验 Hayato 页脚备案文案与链接；构建部署后 curl/脚本检查各站点 HTML 均包含备案号。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-31 | v1.3 | feat/icp-filing | 全站页脚新增备案号 | 构建/页面检查 |
| 2026-12-31 | v1.3 | feat/footer-cleanup | 页脚按语义分组：底栏仅版权+备案，来源/引擎/技术栈归入站点说明，更新日志移入 Oozora 列 | 类型检查/单测/E2E/截图 |
| 2026-12-31 | v1.3 | fix/footer-center | 底栏改为备案号 + 版权居中一行；移除 USBC 写死链接与页脚打赏；首页支持引导（无边框）与打赏墙左右分栏，文案改为「谢谢这些朋友的支持」 | 类型检查/单测/E2E/截图 |
