---
id: F-013
title: AI 多 Key、模型权限与每日额度
status: released
introduced: v1.2
last_updated: 2026-12-27
code:
  - src/lib/server/ai-policy.ts
  - src/lib/server/ai.ts
  - src/app/api/ai/chat/route.ts
  - src/app/api/vision/parse/route.ts
  - src/app/api/admin/ai/route.ts
  - src/components/admin/admin-ai.tsx
  - src/components/board/ai-panel.tsx
  - src/components/library/screenshot-import.tsx
tests:
  - tests/ai-policy.test.ts
  - tests/ai.test.ts
  - tests/vision-config.test.ts
  - tests/vision.test.ts
related_decisions:
  - ADR-0005
---

# F-013 AI 多 Key、模型权限与每日额度

## 背景与问题
DeepSeek 没有免费额度，站点只充值了少量余额；截图识别与 AI 对话如果共用 Key、且任意用户都能随意选模型，很容易被刷干或被人拿去当免费代理。需要在**不暴露 Key** 的前提下，把不同场景、不同用户等级的 Key 分开，按天做本地限额，并在接口层严格校验，防止前端绕过。

## 目标与非目标
- 目标：按「场景（chat / vision）× 等级（normal / vip）」分配 DeepSeek Key；GLM 免费额度分场景使用；普通用户/游客默认只能用 GLM 免费模型；充值 / 创始版 / 管理员可选 DeepSeek；每日额度本地计数、全站 DeepSeek 兜底；后台可配置额度并查看 Key 脱敏状态与今日用量。
- 非目标：不做按 DeepSeek Key 的官方额度查询（官方无此接口/能力，全部本地限制）；不提供用户级自定义 Key 池；不做多实例共享计数（单机单进程 SQLite 足够，后续多实例需迁移计数存储）。

## 模型目录（`src/lib/server/ai.ts` `AI_MODELS`）
| 场景 | 提供方 | 模型 ID | 展示名 | 免费 |
| --- | --- | --- | --- | --- |
| 对话 | 智谱 GLM | `glm-4.7-flash` | GLM-4.7-Flash | 是 |
| 对话 | 智谱 GLM | `glm-4-flash-250414` | GLM-4-Flash | 是 |
| 对话 / 视觉 | DeepSeek | `deepseek-flash` | DeepSeek V4.1-Flash | 否 |
| 视觉 | 智谱 GLM | `glm-4v-flash` | GLM-4V-Flash | 是 |
| 视觉 | 智谱 GLM | `glm-4.1v-thinking-flash` | GLM-4.1V-Thinking-Flash | 是 |
| 视觉 | 智谱 GLM | `glm-4.6v-flash` | GLM-4.6V-Flash | 是 |

顺序即前端下拉与默认推荐顺序：`glm-4v-flash` 排首位作为默认视觉模型，`glm-4.6v-flash` 因 stg 实测响应偏慢（约 65–110s）放在视觉列表末尾，避免被默认选中。

模型由服务端目录集中定义；前端只能提交目录中的 `provider + model`，服务端 `resolveAllowedModel()` 按当前访问者等级与后台开关过滤，越权返回 403，未知模型返回 400。

## Key 分配（只存服务端环境变量，禁止提交仓库）
| 环境变量 | 用途 |
| --- | --- |
| `ZHIPU_CHAT_API_KEY` | 智谱 GLM · AI 对话 |
| `ZHIPU_VISION_API_KEY` | 智谱 GLM · 截图识别 |
| `DEEPSEEK_CHAT_NORMAL_API_KEY` | DeepSeek · AI 对话（普通用户，后台开启后） |
| `DEEPSEEK_CHAT_VIP_API_KEY` | DeepSeek · AI 对话（充值 / 创始版 / 管理员） |
| `DEEPSEEK_VISION_NORMAL_API_KEY` | DeepSeek · 截图识别（普通用户，后台开启后） |
| `DEEPSEEK_VISION_VIP_API_KEY` | DeepSeek · 截图识别（充值 / 创始版 / 管理员） |
| `ZHIPU_API_KEY` / `DEEPSEEK_API_KEY` | 旧变量，仅作对应提供方兜底（`resolveAiKey()` 顺序读取） |

Key 状态只在后台「AI 与额度」展示配置状态、生效变量名与脱敏值（如 `sk-6a…1264`），完整 Key 不进入接口响应、日志或数据库。

## 用户等级与默认额度
等级判定 `aiTierForUser()`：未登录 = `guest`；`role=admin`、`is_founder=1` 或 `tier=vip` = `vip`；其余登录用户 = `normal`。额度配置存 `settings` 表 `ai_policy`（JSON，后台「AI 与额度」可改；`getQuotaView()` 计算剩余）：

| 档位 | 截图识别 / 天 | AI 对话 / 天 | DeepSeek |
| --- | --- | --- | --- |
| 游客（按 IP 哈希计数） | 3 | 10 | 不可用 |
| 普通注册用户 | 10（总） | 30（总） | 默认关闭；后台开启后默认 3 图 / 10 句，另受单独上限约束 |
| 充值 / 创始版 / 管理员 | 50（总） | 150（总） | 可用；其中 DeepSeek 20 图 / 60 句 |
| 全站兜底 | 30 | 70 | 跨功能总上限 100 次（分功能与总上限任一达到即降级） |

- 计数表 `ai_usage(day, scope, scope_key, feature, provider)`：`day` 按 **Asia/Shanghai** 自然日 `YYYY-MM-DD`；游客 `scope=guest, scope_key=IP 的 SHA-256 前 16 位`；登录用户 `scope=user, scope_key=userId`；全站 DeepSeek 使用 `scope=global, scope_key=all`。
- 调用前 `reserveAiQuota()` 在同一事务内校验「总次数上限 + DeepSeek 单独上限 + 全站 DeepSeek 分功能上限 + 全站 DeepSeek 总上限」并预占 +1，防止并发超发；模型调用失败时 `releaseAiQuota()` 归还；`chatCompleteWithFallback()` 自动回退到另一提供方成功后，`switchAiQuotaProvider()` 把计数从首选提供方移到实际提供方（如 DeepSeek → GLM 时同时归还全站 DeepSeek 计数）。
- 全站兜底：`globalDeepseekVision`（截图识别）、`globalDeepseekChat`（AI 对话）与 `globalDeepseek`（跨功能总上限）均可后台配置（默认 30 / 70 / 100）；旧配置只有 `globalDeepseek` 时，分功能上限按旧总上限补齐（`normalizeAiPolicy`）。任一上限达到时 `reserveAiQuota()` 返回 `AI_GLOBAL_QUOTA_EXCEEDED` 且 `fallbackTo: 'zhipu'`；`/api/ai/chat` 与 `/api/vision/parse` 随即改用当前账号可用且已配置的智谱 GLM 模型继续服务（占用用户自身总次数额度，不再占用 DeepSeek 计数），响应带 `fallbackFrom: { provider:'deepseek', label:'DeepSeek', code:'GLOBAL_QUOTA_EXCEEDED' }`，前端提示已自动降级。若用户自身总次数也已用完，则返回对应的额度错误。
- 接口仍保留 IP 频控（AI 对话 30 次/10 分钟；内置视觉模型由每日额度约束，用户自带 Key 的视觉接口 60 次/10 分钟）作为防突发保护。

## 接口与前端
- `GET /api/ai/chat`：返回 `tier / tierLabel / models（当前等级可选模型与 configured）/ defaultModel / quota`；保留旧 `providers / defaultProvider` 字段兼容。
- `POST /api/ai/chat`：body 增 `model`；先 `resolveAllowedModel('chat', tier, ...)`，再 `reserveAiQuota()`，调用 `chatCompleteWithFallback({ provider, model, tier, canUse, modelFor })`；`canUse/modelFor` 只允许当前等级可用且已配置的提供方回退；返回 `quota` 供前端刷新剩余次数。
- `GET /api/vision/parse`：返回 `models / defaultModel / quota / tier`，保留旧 `builtin / model` 字段。
- `POST /api/vision/parse`：
  - 携带 `apiKey`（用户自带 Key）：走原有 `resolveVisionConfig()` 自定义接口路径，不消耗站点额度，也不受内置模型目录限制；只做 IP 限流。
  - 未携带 `apiKey`（站点内置）：`resolveAllowedModel('vision', tier, ...)` → `providerRuntime(provider, { feature:'vision', tier, model })` → `reserveAiQuota()` → `parseScreenshot()`；接口会拒绝游客/未授权的 DeepSeek 请求并返回对应错误（`MODEL_FORBIDDEN` / `AI_QUOTA_EXCEEDED` / `AI_DEEPSEEK_QUOTA_EXCEEDED`）；全站 DeepSeek 上限达到时会自动降级到智谱 GLM 视觉模型（`fallbackFrom`）。
- 前端 `AiPanel` 与服务端模型选择器展示 `提供方 · 模型（付费额度 / 未配置）`，展示「今日剩余 X / Y 次（DeepSeek 剩余…）」；额度耗尽或模型禁用时禁用输入并给出提示；`ScreenshotImport` 在非自定义 Key 时展示识别模型下拉与剩余额度，识别成功后刷新额度。
- 后台 `GET/PUT /api/admin/ai` + `AdminAi`：查看各 Key 配置状态与脱敏值、编辑各档额度与普通用户 DeepSeek 开关、恢复默认值、查看今日汇总（对话/识别总量与 GLM/DeepSeek 拆分、全站 DeepSeek 分功能已用与总计/总上限）与按用户/游客的用量明细；可选模型目录只读展示，按提供方（智谱 GLM / DeepSeek）分组（`data-ai-model-group`），组头标明模型数量与「全部免费 / 含免费与付费 / 付费计入每日额度」。

## 边界与错误处理
- 自定义 Key 路径不消耗站点额度、不使用站点 Key；用户自己的 Key 只保存在浏览器 localStorage（`bd-vision-settings`）并随单次请求转发，不写库。
- 修改模型或 Key 环境变量后需重启服务进程；后台仅展示状态，不提供在线写入 Key（避免密钥落库/泄漏）。
- 额度按自然日重置（北京时间 0 点）；修改后台额度立即生效，已用计数不清零。
- `resolveAllowedModel()` 对「模型存在但当前等级不可用」返回 403 文案（游客仅 GLM；普通用户可联系管理员开启 DeepSeek），对「模型/提供方不存在」返回 400，不泄露 Key 配置细节；仅当所选模型对应的 Key 未配置时返回 `NO_AI_CONFIG`。

## 验收标准
- 游客与普通用户默认只能看到并使用 GLM 免费模型；直接 POST DeepSeek 模型返回 403，不消耗额度。
- 普通用户达到 10 图 / 30 句后返回 429 额度用完；充值 / 创始版 50/150，DeepSeek 另有 20/60 与全站 100 兜底。
- 后台开启普通用户 DeepSeek 后，普通用户可选 DeepSeek 且单独额度生效；关闭后再次被拒。
- 调用失败（模拟上游错误）后额度被归还；自动回退到 GLM 时 DeepSeek 计数归零且总量正确。
- 后台 Key 状态不出现完整 Key；今日用量与 `ai_usage` 计数一致。

## 测试与验证
- `tests/ai-policy.test.ts`：等级映射、按场景/等级选 Key、脱敏状态、模型目录与越权拒绝、普通用户开关、游客/普通/充值额度、全站 DeepSeek 兜底、失败归还、回退转移计数、北京时间自然日、设置规整。
- `tests/ai.test.ts`、`tests/vision-config.test.ts`、`tests/vision.test.ts`：原有 DeepSeek 思考预算/回退、视觉配置与识别逻辑回归。
- 本地：`npm run typecheck`、`npm test`、`npm run build` 通过（详见 `releases/v1.2.md`）。
- stg 实测（2026-12-28）：6 个 Key 上游直连均 200；经应用接口管理员身份，`/api/ai/chat` 的 DeepSeek 与 GLM 对话均 200，`/api/vision/parse` 的 `glm-4v-flash`、`glm-4.6v-flash` 与修复后的 `deepseek-flash` 均 200 并解析出牌例；DeepSeek 视觉需默认关闭 thinking（见 F-005 与 `releases/v1.2.md`）。

## 迭代记录
| 日期 | 版本 | 提交 | 变更 | 验证 |
| --- | --- | --- | --- | --- |
| 2026-12-27 | v1.2 | feat/v1.2-ai-tiers-tags-support | 新增多 Key 分场景/等级、每日额度与全站兜底、模型权限校验、后台 AI 与额度页、前端额度/模型展示 | 单测 / 类型检查 / 构建 |
| 2026-12-28 | v1.2 | 343a423 | 全站 DeepSeek 兜底区分截图识别与 AI 对话并新增跨功能总上限，达上限自动降级到智谱 GLM；视觉模型顺序调整，默认 glm-4v-flash | 单测 / 类型检查 / 浏览器实测 |
