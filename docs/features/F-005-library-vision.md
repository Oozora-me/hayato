---
id: F-005
title: 本地牌库与截图识别导入
status: released
introduced: v0
last_updated: 2026-12-28
code:
  - src/components/library/library-view.tsx
  - src/components/library/local-collection-view.tsx
  - src/components/library/screenshot-import.tsx
  - src/lib/client/local-store.ts
  - src/lib/server/vision.ts
  - src/lib/server/vision-config.ts
  - src/lib/server/vision-hands.ts
tests:
  - tests/vision.test.ts
  - tests/vision-config.test.ts
related_decisions: []
---

# F-005 本地牌库与截图识别导入

## 背景与问题
个人练习牌不想上传也能快速解析/推演；手上有 PBN 文件或只有截图牌型时，需要低门槛导入。后续登录用户可在空间内上传共享。

## 目标与非目标
- 目标：`/library` 本地牌库（IndexedDB，无需登录）；粘贴/拖入 PBN 或上传文件；读取后四家 Reveal（Show）并可进入工作台；截图识别发牌并生成 PBN；管理员可将本地牌集上传到允许上传的云端牌集（默认「牌友上传」）。
- 非目标：本地牌库不做云同步；截图识别不保证数学意义上的 100% 识别（需人工校对）。

## 实现说明
- **本地牌库**：`local-store.ts` 使用 IndexedDB 存本地牌集与牌局；编辑保存只写本地；不请求服务器。
- **录入**：支持粘贴多副 PBN、选择文件、导入现有牌集；解析复用 `F-001`。
- **上传云端**：登录用户在本地牌库界面按「先选空间 → 再选目标牌集」双列对齐下拉选择：空间列表只包含当前用户有可上传目标的空间，服务端按「主空间优先 → 空间顺序」排序并默认选中主空间；空间 `allow_member_upload=1` 是上传总开关，关闭时该空间内任何牌集（含个人牌集与已开启 `allow_upload` 的普通牌集）都不会列出，接口直接拒绝（403），站点管理员也不例外。目标牌集列表只包含当前用户在该空间内有权限上传的牌集：普通用户为自己的个人牌集；空间 owner/editor 为空间内有编辑权限且同时公开并开启 `allow_upload=1` 的非个人牌集；站点管理员为公开且 `allow_upload=1` 的非个人牌集或自己的个人牌集。关闭「允许本地牌库上传到此牌集」或私密的非个人牌集不会列出，直接调用接口也会被拒绝。上传成功后在目标牌集下新建轮次。
- **截图识别**：弹窗关闭时清空已选图片/识别结果/导入状态，重新打开不会残留上一张图；识别完成后自动滚动到结果区，导入成功以底部 Toast 提示并可直达牌局；图片选择后可放大预览；前端发送到服务端 `/api/vision`，服务端调用配置的视觉模型（`src/lib/server/vision.ts` / `vision-config.ts`）识别四家手牌、发牌人、叫牌等；边界手牌修复逻辑在 `vision-hands.ts`；返回 PBN 供确认导入。
- **截图识别模型选择（v1.2）**：弹窗提供「识别方式：站点内置模型 / 我的 API Key」切换（`data-vision-source-panel`）。站点内置模式展示服务端按账号等级返回的可用视觉模型下拉、今日剩余额度与等级（游客/普通用户仅智谱 GLM；充值/创始版或后台开放后的普通用户可选 DeepSeek），并把选中的 `provider + model` 随请求提交，服务端按权限与额度校验；自定义 Key 模式填写 Base URL / 模型名 / API Key，仅保存在浏览器 localStorage，请求走自带 Key 路径、不占用站点额度（60 次/10 分钟 IP 限流）。即使浏览器里此前保存过自定义 Key，重新打开弹窗也默认展示内置模型选择器（只有服务端没有可用内置模型时才自动切到自定义 Key），随时可手动切换，避免旧配置把内置模型入口隐藏。
- 模型/接口配置由服务端环境变量控制，前端不接触 Key。
- 请求容错：`requestContent` 对瞬时网络失败（连接被重置、DNS 抖动等）最多重试 2 次（共 3 次尝试，间隔 250ms/750ms）；fetch 失败后的 `node:http/https` 直连使用 `agent: false` 全新连接，避免复用已断开的 keep-alive 连接；超时不重试；网络与模型 HTTP 错误写入服务端日志（`[vision] ...`）。
- 推理模型 thinking（v1.2 修复）：DeepSeek 视觉模型（`deepseek-flash`）为推理模型，默认开启 thinking 时会先输出 `reasoning_content`，耗尽 `max_tokens=1024` 后正文 `content` 为空，导致 `/api/vision/parse` 返回 502 `BAD_MODEL_OUTPUT`。`requestContent` 现对 DeepSeek 模型默认附带 `thinking: { type: 'disabled' }`（`shouldDisableDeepSeekThinking()`，环境变量 `DEEPSEEK_THINKING=on` 可恢复开启），实测 stg 上约 2s 返回正文并解析出牌例。

## 边界与错误处理
- 图片过大/格式不符/无手牌/识别不完整时给出问题列表，不直接生成残缺 PBN。
- 本地存储清空/隐私模式不可用时提示；上传失败保留本地数据。

## 验收标准
- 无需登录即可在本地库解析、查看、演示、编辑 PBN。
- 截图识别可识别标准牌桌发牌并回填可编辑 PBN；上传按账号权限与空间顺序选择目标（主空间优先），不能越权上传到未授权空间/牌集。

## 测试与验证
`tests/vision.test.ts`（含边界手牌不完整校验）、`tests/vision-config.test.ts`；本地/线上 E2E 覆盖本地库基础流程。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | 86a1642 | 截图识别/本地牌库初版 | 单测 |
| 2026-12-24 | v0 | c894db8 | 本地牌库上传指定牌集、上传开关 | 单测/手测 |
| 2026-12-24 | v0 | 6fdfafc / 7d32442 | 识别边界手牌救援与叫牌解析 | 单测 |
| 2026-12-25 | v0 | c1feca4 | 上传目标权限说明、识别选图放大预览 | 冒烟/E2E |
| 2026-12-26 | v1.1 | fix/vision-network-retry | 视觉请求瞬时网络失败自动重试 + 全新直连连接 + 错误日志 | 单测/E2E |
| 2026-12-26 | v1.1 | feat/space-aware-upload-targets / fix/upload-space-collection-flow / fix/admin-upload-targets | 上传目标改为「空间 → 目标牌集」两级下拉（始终显示），牌集以当前用户编辑权限为准，主空间优先；真实管理员账号补充自己的个人牌集/可编辑牌集 | 单测/E2E，stg→prod 发布 |
| 2026-12-26 | v1.1 | fix/ui-interaction-polish | 上传选择控件双列对齐修复错位；截图识别弹窗关闭重置状态、结果自动滚动、导入成功 Toast 提示 | 单测/E2E |
| 2026-12-26 | v1.1 | fix/collection-modal-upload-gate | 非个人牌集上传严格校验 `allow_upload=1` 且公开；关闭上传的牌集不出现在目标列表，接口拒绝空间编辑者越权上传 | 单测/E2E |
| 2026-12-26 | v1.1 | fix/space-collections-upload-gate | 空间 `allow_member_upload=0` 时所有牌集不可作为上传目标（含站点管理员上传 Oozora「牌友上传」）；空间管理展示关联牌集 | 单测/E2E |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 截图识别改为按等级可用模型（GLM 免费视觉模型 / 充值·创始版可用 DeepSeek）、展示今日剩余额度与模型选择；自带 Key 仍走自定义接口不耗站点额度（60 次/10 分钟 IP 限流）；本地牌局支持牌例标签（IndexedDB 保存） | 单测/类型检查/构建 |
| 2026-12-28 | v1.2 | eaaa01c | DeepSeek 视觉默认关闭 thinking（`DEEPSEEK_THINKING=on` 可恢复），修复推理耗尽 `max_tokens` 导致正文为空、接口 502 `BAD_MODEL_OUTPUT` | 单测/类型检查/stg 实测（真实牌局截图 200） |
| 2026-12-28 | v1.2 | a916bb9 | 视觉默认模型改为 `glm-4v-flash`，实测偏慢的 `glm-4.6v-flash` 移至列表末尾 | 单测/stg 与 prod 部署验证 |
| 2026-12-28 | v1.2 | feat/v1.2-ai-tiers-tags-support | 修复保存过自定义 Key 后看不到内置模型选择器：识别方式改为显式切换「站点内置模型 / 我的 API Key」，默认内置模型并始终显示模型下拉与额度；自定义 Key 设置收进独立面板 | 类型检查/单测/浏览器实测 |
