---
id: F-009
title: 发布体验、主题与移动端大字适配
status: released
introduced: v0
last_updated: 2026-12-31
code:
  - src/lib/changelog.ts
  - src/components/changelog.tsx
  - src/components/global-tooltip.tsx
  - src/components/select-field.tsx
  - src/components/site-chrome.tsx
  - src/app/layout.tsx
  - src/app/globals.css
  - src/components/board/bridge-table.tsx
tests:
  - tests/changelog.test.ts
  - tests-e2e/site.test.mjs
related_decisions: []
---

# F-009 发布体验、主题与移动端大字适配

## 背景与问题
版本更新需要让用户知道改了什么；大量纯图标按钮需要统一提示；手机/微信字体放大时必须保证 52 张牌完整可见且不破坏常规视口。

## 目标与非目标
- 目标：版本更新弹窗与可随时查看的弱化入口；全局统一悬浮提示；下拉选择器统一；浅/深主题；大字号/微信字体缩放下的牌桌自适应布局；更新日志与发布流程同步。
- 非目标：不追求适配所有老旧 WebView 的高级 CSS；不引入第三方 UI/提示库。

## 实现说明
- **更新日志**：`src/lib/changelog.ts` 维护 `CURRENT_VERSION`（当前 `v1.1`）与 `CHANGELOG`；`ChangelogDialog` 首次访问新版本 650ms 后自动弹（管理后台除外），已读写 `localStorage('hayato:changelog-seen')`；页脚弱化入口可重新打开；支持 Esc/遮罩关闭。
- **Toast 规范**：`src/components/toast.tsx` 提供 `useToast` 与 `ToastViewport`（固定底部、z-index 150、成功/错误/信息三种样式、自动关闭与手动关闭），空间设置反馈与截图导入成功统一使用；`src/components/switch.tsx` 提供统一 `role=switch` 开关控件。
- **弹窗规范**：更新日志、赞赏、使用视频、截图识别、后台牌集新建/编辑等弹窗限制最大高度（`calc(100dvh - 安全边距)`）并内部滚动；通过 `src/lib/use-body-scroll-lock.ts` 在打开时锁定 `html/body` 滚动（支持多层叠加与关闭恢复、滚动条宽度补偿），避免底层页面跟随滚动。
- **全局提示**：`GlobalTooltip` 挂根布局，监听带 `title` 元素悬浮，接管原生 title 避免延迟/不显示；支持 `aria-disabled` 与 `data-no-tooltip` 跳过。**仅鼠标悬停生效**（`pointerover/pointerout` 且 `pointerType === 'mouse'`、设备满足 `(hover: hover) and (pointer: fine)`），触摸/触控笔点按不弹提示，避免手机上点「打开/关闭导航菜单」等按钮时提示浮层遮挡界面；`touchstart` 时立即隐藏。顶栏/页脚/反馈入口移除重复按钮文字的多余 `title`（菜单开关、登录、注册、个人中心、更新日志、反馈），保留术语解释、快捷键与禁用原因等有用提示，无障碍名称由 `aria-label` 承担。
- **下拉**：`SelectField` 统一原生下拉三角位置与外观。
- **主题**：`ThemeToggle` 持久化 `localStorage('bd-theme')`，根布局 `beforeInteractive` 主题脚本避免闪烁；`html` 设置 `text-size-adjust: 100%` 防系统自动放大；投屏 `data-present` 控制页面滚动。
- **大字适配**：`BridgeTable` 用独立探针 `.bt-font-probe` 测量字体缩放倍率（不受 `--bt-rank-font` 影响）；字号被放大 >1.08 倍时开 `.is-font-fit`，牌桌高度自适应、按视觉字号算行高/间距、隐藏 HCP，保证手牌完整；观测 probe 尺寸变化与窗口 resize。**注意**：不能用 `.bt-ranks` 自身计算字号写回 `--bt-rank-font`，会与 WebView 字体缩放形成正反馈（见复盘）。
- 常规手机视口不触发 `.is-font-fit`。

## 边界与错误处理
- 读 `localStorage` 异常（隐私模式）被吞掉不阻塞页面；未读版本只弹一次；管理后台不自动弹。
- 无 `title`/自定义浮层元素不显示提示；滚动/点击/离开时隐藏；触摸设备（含平板、手机）不显示悬浮提示。
- 极端的微信字体缩放：探针测量倍率、视觉字号封顶 56px，字号/布局保持稳定。

## 验收标准
- 新版本首次访问自动弹一次，关闭后不重复，页脚可打开；管理后台不自动弹；内容超长时弹窗不超过视口高度且内部滚动，打开期间底层页面不可滚动、关闭后恢复。
- 最小字号 20px 与 `text-size-adjust: 130%` 场景：`.is-font-fit` 启用、52 张牌完整无裁切无横向溢出、牌桌高度不异常；常规 390×844 不启用。
- 纯图标按钮悬浮提示可见。

## 测试与验证
`tests/changelog.test.ts`；`tests-e2e/site.test.mjs`（弹窗、页脚入口、最小字号 20px、text-size-adjust 130% 回归、常规视口不触发）；线上站点 E2E 通过。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-24 | v0 | ee8c852 / c894db8 | 全局提示、统一下拉 | E2E |
| 2026-12-25 | v0 | c1feca4 | 更新日志 v0、大字适配初版 | 单测/E2E |
| 2026-12-25 | v0 | 1b3af1c | 页脚更新日志入口弱化 | E2E |
| 2026-12-25 | v0 | bc337aa | 修复字体缩放反馈循环（独立探针 + 反推字号） | 复盘/E2E/线上 |
| 2026-12-26 | v1.1 | 见 releases/v1.1.md | 弹窗最大高度 + 内部滚动 + 打开锁定底层滚动；新增统一 Toast 与 Switch | 单测/E2E |
| 2026-12-26 | v1.1 | fix/ui-interaction-polish | 空间设置与截图导入反馈改用 Toast，空间开关统一 Switch | E2E |
| 2026-12-26 | v1.1 | fix/collection-modal-upload-gate | 后台牌集新建/编辑改为弹窗并接入滚动锁与 Esc | E2E |
| 2026-12-31 | v1.3 | feat/ux-analytics-icp | 移动端触摸设备禁用悬浮提示，清理顶栏/页脚/反馈入口冗余提示（菜单开关、登录注册、个人中心、更新日志、反馈） | 类型检查/E2E |
