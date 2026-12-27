# ADR-0005 AI 多 Key 分场景配额与本地每日限额

- 状态：accepted
- 日期：2026-12-27
- 关联功能：F-013、F-014、F-015

## 背景
站点使用智谱 GLM 免费模型与 DeepSeek 付费模型。DeepSeek 没有免费额度且不支持按 Key 设置官方配额，只能由本地控制消耗；如果把同一把 Key 用于所有场景和所有用户，任何接口被高频调用都会直接烧掉余额。此外，游客、普通注册用户、充值/创始版用户在成本承担上应区别对待，且接口必须防止前端绕过低等级限制选择昂贵模型。

## 决策
1. **Key 按「场景 × 等级」拆分**：对话与截图识别分开（`ZHIPU_CHAT_API_KEY` / `ZHIPU_VISION_API_KEY`），DeepSeek 再按普通（normal）与充值/创始/管理员（vip）拆为 `DEEPSEEK_CHAT_NORMAL_API_KEY`、`DEEPSEEK_CHAT_VIP_API_KEY`、`DEEPSEEK_VISION_NORMAL_API_KEY`、`DEEPSEEK_VISION_VIP_API_KEY`；旧 `ZHIPU_API_KEY` / `DEEPSEEK_API_KEY` 仅作兜底。Key 只存服务端环境变量，后台仅展示脱敏状态。
2. **服务端模型目录 + 权限校验**：模型清单写死在 `src/lib/server/ai.ts` 的 `AI_MODELS`；`ai-policy.ts` 的 `listModelsFor()` / `resolveAllowedModel()` 按用户等级与后台开关过滤，POST 接口必须重新校验，越权返回 403、未知模型 400。
3. **每日额度本地计数**：新增 `ai_usage(day, scope, scope_key, feature, provider)`（迁移 `v1_03`），按北京时间自然日计数；游客按 IP 的 SHA-256 短哈希、登录用户按 userId、全站 DeepSeek 单独一行。调用前在同一 SQLite 事务中校验并预占（防止并发超发），失败归还，自动回退时转移提供方计数。
4. **默认额度**：游客 3 图 / 10 句；普通用户 10 / 30 且 DeepSeek 默认关闭（开启后默认 3 / 10）；充值 / 创始版 / 管理员 50 / 150（DeepSeek 20 / 60）；全站 DeepSeek 100 次/天兜底。额度存 `settings.ai_policy`，后台「AI 与额度」可调。
5. **用户自带 Key 路径**：截图识别原有「填写自己的 API Key」仍允许，走用户自己的接口与模型，不消耗站点额度，只做 IP 限流；不写入服务器数据库。

## 理由
- 分 Key 后即使某个场景被异常调用，也能限制损失范围并快速定位；普通用户默认只用免费 GLM，付费 DeepSeek 只对充值/创始/管理员开放或由管理员显式开启。
- SQLite 事务预占在单机单进程部署下足够可靠，不引入 Redis；计数失败不影响主流程（归还/转移异常只记录日志）。
- 默认额度在成本与体验间折中：普通用户够日常复盘，充值/创始用户显著更高但全站兜底仍可控。

## 代价与约束
- 多实例部署时 `ai_usage` 需改为共享存储或集中限流；内存频控也需替换。
- 修改 Key 需重启进程；后台不能在线改 Key（避免密钥落库）。
- 额度按账号/微信充值状态手动设置，不自动续期或按天购买；管理员调整额度立即生效但不清零已用计数。
- 调低额度不会中断进行中的请求，但新请求立即受限。
