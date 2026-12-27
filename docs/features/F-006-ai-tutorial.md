---
id: F-006
title: AI 牌局助教与首页引导视频
status: released
introduced: v0
last_updated: 2026-12-26
code:
  - src/components/board/ai-panel.tsx
  - src/lib/server/ai.ts
  - src/app/api/ai/chat/route.ts
  - src/components/tutorial-video.tsx
  - scripts/record-tutorial.cjs
  - scripts/record-tutorial.sh
tests:
  - tests/ai.test.ts
  - tests-e2e/workbench.test.mjs
related_decisions: []
---

# F-006 AI 牌局助教与首页引导视频

## 背景与问题
桥牌复盘/教学希望获得针对当前牌局的自然语言点评；首次访问用户需要快速了解产品怎么用。

## 目标与非目标
- 目标：服务端代理多模型（智谱 GLM / DeepSeek）生成牌局点评；带当前 PBN 与双明手结果上下文；学生/用户无需自备 API Key；首页有可自动播放的引导视频。
- 非目标：不做训练/微调；不向客户端暴露 Key；不做对话历史云端同步。

## 实现说明
- `/api/ai/chat`：zod 校验、限流；`src/lib/server/ai.ts` 根据环境变量选择提供商/模型（默认 DeepSeek `deepseek-flash`；支持 GLM），组装包含当前牌局 PBN、定约、双明手摘要的提示词。
- DeepSeek 为推理模型：默认发送 `thinking: {type:'disabled'}`、`max_tokens` 默认 1200 上限 4096，空正文且 `length` 时重试一次；区分 `MODEL_TRUNCATED` / `MODEL_CONTENT_FILTERED` / `MODEL_NO_CONTENT` 错误。
- 前端 `AiPanel` 输入问题、显示加载/错误/正文；聊天记录由 `BoardWorkbench` 按牌局 id 持有并传入 `AiPanel`，切换「叫牌」等标签再切回不丢失，请求进行中切走也会保留返回的回复；无 Key 时提示配置方式。
- 模型容错：`chatComplete` 将 HTTP 402 归类为 `MODEL_BILLING`、401/403 为 `MODEL_AUTH`；`chatCompleteWithFallback` 在首选模型余额不足/鉴权失败/限流（429）/网络不可达时，自动切换到另一个已配置模型并返回 `fallbackFrom`，前端以顶部提示条说明已切换及原因；无备用模型时给出清晰中文提示。
- **引导视频**：`public/tutorial/hayato-tour.mp4` + `poster.jpg` + `manifest.json`（内容哈希 `?v=` 失效）；`npm run tour:record` 用 Playwright 自动走流程录制并 ffmpeg 转码。

## 边界与错误处理
- 模型超时/限流/内容策略/无正文返回可读错误并允许重试；余额不足（402）不再直接暴露英文上游错误与 request_id，优先自动切换备用模型。
- 未配置 API Key 时功能不可用但页面其余功能不受影响；不把 Key 或完整服务端错误泄露给客户端。

## 验收标准
- 配置 Key 后能返回非空中文点评；无 Key/上游错误显示明确提示
- 视频弹窗首次/再次打开可播放，视频与 manifest 哈希一致；更新功能后可重录发布

## 测试与验证
`tests/ai.test.ts`（含 402 错误分类与备用模型自动切换）；工作台 E2E 模拟 `/api/ai/chat` 验证切换标签保留聊天记录与进行中回复；本地 E2E 接口校验（`E2E_LIVE_AI=1` 可测真实 DeepSeek，默认跳过）；线上曾用真实 Key 验证返回正文。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | v0 | c74d57d | AI 助教初版与引导视频 | 手测 |
| 2026-12-24 | v0 | a89e04f | 修复 DeepSeek 推理耗尽 token 空正文 | 单测/E2E |
| 2026-12-26 | v1.1 | fix/primary-space-ai-chat | 聊天记录按牌局保存在工作台层（切标签不丢）；402/鉴权/限流/网络失败自动切换备用模型并提示 | 单测/E2E |
| 2026-12-25 | v0 | c1feca4 | 引导视频重录脚本与 manifest 哈希 | 冒烟/E2E |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 多 Key 按场景/等级分配（GLM 免费文本模型、DeepSeek 普通/充值 Key）；模型目录与接口层权限校验；每日额度按北京时间自然日计数（游客 3 图/10 句、普通 10/30 且 DeepSeek 默认关闭、充值·创始 50/150 含 DeepSeek 20/60、全站 DeepSeek 100）；失败归还与回退转移计数；后台「AI 与额度」；AI 面板展示剩余额度与可选模型 | 单测/类型检查/构建（详见 F-013） |
