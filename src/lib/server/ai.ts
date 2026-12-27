/**
 * 服务端 AI 调用：复用 bridge-bidding-assistant 里的可用模型（智谱 GLM / DeepSeek）。
 * Key 只从服务端环境变量读取，绝不返回给浏览器。
 */
export type AiProviderId = 'zhipu' | 'deepseek';
export type AiFeature = 'chat' | 'vision';
/** 访问者等级：游客 / 普通注册用户 / 充值打赏或创始版（管理员按最高等级） */
export type AiAccessTier = 'guest' | 'normal' | 'vip';

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  model: string;
  configured: boolean;
}

/** 内置模型目录：只收录智谱免费模型与 DeepSeek 当前在售模型 */
export interface AiModelDef {
  id: string;
  provider: AiProviderId;
  providerLabel: string;
  label: string;
  features: AiFeature[];
  free: boolean;
}

export const AI_MODELS: AiModelDef[] = [
  { id: 'glm-4.7-flash', provider: 'zhipu', providerLabel: '智谱 GLM', label: 'GLM-4.7-Flash', features: ['chat'], free: true },
  { id: 'glm-4-flash-250414', provider: 'zhipu', providerLabel: '智谱 GLM', label: 'GLM-4-Flash', features: ['chat'], free: true },
  { id: 'glm-4v-flash', provider: 'zhipu', providerLabel: '智谱 GLM', label: 'GLM-4V-Flash', features: ['vision'], free: true },
  {
    id: 'glm-4.1v-thinking-flash',
    provider: 'zhipu',
    providerLabel: '智谱 GLM',
    label: 'GLM-4.1V-Thinking-Flash',
    features: ['vision'],
    free: true,
  },
  // glm-4.6v-flash 实测响应明显偏慢，放在视觉列表末尾，避免作为默认推荐模型
  { id: 'glm-4.6v-flash', provider: 'zhipu', providerLabel: '智谱 GLM', label: 'GLM-4.6V-Flash', features: ['vision'], free: true },
  {
    id: 'deepseek-flash',
    provider: 'deepseek',
    providerLabel: 'DeepSeek',
    label: 'DeepSeek V4.1-Flash',
    features: ['chat', 'vision'],
    free: false,
  },
];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderRuntime {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface ProviderRuntimeOptions {
  feature?: AiFeature;
  tier?: AiAccessTier;
  model?: string;
}

export class AiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.status = status;
  }
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function defaultModelFor(id: AiProviderId, fallback: string): string {
  const explicit = (id === 'zhipu' ? process.env.ZHIPU_MODEL : process.env.DEEPSEEK_MODEL)?.trim();
  if (explicit) return explicit;
  // 环境里配了全局默认模型（AI_DEFAULT_PROVIDER + AI_DEFAULT_MODEL）且正好指向这家时采用它
  if (process.env.AI_DEFAULT_PROVIDER?.trim() === id) {
    const shared = process.env.AI_DEFAULT_MODEL?.trim();
    if (shared) return shared;
  }
  return fallback;
}

/**
 * 按「场景 + 等级」排列候选 Key 环境变量：
 * - 智谱 GLM：截图识别用 ZHIPU_VISION_API_KEY，对话用 ZHIPU_CHAT_API_KEY（免费额度）；
 * - DeepSeek：截图识别 normal/vip 分别用 DEEPSEEK_VISION_NORMAL/VIP_API_KEY，
 *   对话 normal/vip 分别用 DEEPSEEK_CHAT_NORMAL/VIP_API_KEY；
 * - 旧变量 ZHIPU_API_KEY / DEEPSEEK_API_KEY 仅作兜底，不再作为主配置。
 */
export function candidateKeyEnvs(provider: AiProviderId, feature: AiFeature, tier: AiAccessTier): string[] {
  if (provider === 'zhipu') {
    return feature === 'vision' ? ['ZHIPU_VISION_API_KEY', 'ZHIPU_API_KEY'] : ['ZHIPU_CHAT_API_KEY', 'ZHIPU_API_KEY'];
  }
  if (feature === 'vision') {
    return tier === 'vip'
      ? ['DEEPSEEK_VISION_VIP_API_KEY', 'DEEPSEEK_API_KEY']
      : ['DEEPSEEK_VISION_NORMAL_API_KEY', 'DEEPSEEK_API_KEY'];
  }
  return tier === 'vip' ? ['DEEPSEEK_CHAT_VIP_API_KEY', 'DEEPSEEK_API_KEY'] : ['DEEPSEEK_CHAT_NORMAL_API_KEY', 'DEEPSEEK_API_KEY'];
}

/** 找到实际生效的 Key 及其环境变量名（只返回给服务端逻辑，绝不返回完整 Key 给浏览器） */
export function resolveAiKey(
  provider: AiProviderId,
  feature: AiFeature,
  tier: AiAccessTier,
): { key: string; envName: string } | null {
  for (const name of candidateKeyEnvs(provider, feature, tier)) {
    const value = process.env[name]?.trim();
    if (value) return { key: value, envName: name };
  }
  return null;
}

export function providerRuntime(id: AiProviderId, opts: ProviderRuntimeOptions = {}): ProviderRuntime | null {
  const feature = opts.feature ?? 'chat';
  const tier = opts.tier ?? 'normal';
  const resolved = resolveAiKey(id, feature, tier);
  if (!resolved) return null;
  if (id === 'zhipu') {
    return {
      id,
      label: '智谱 GLM',
      baseUrl: trimSlash(process.env.ZHIPU_BASE_URL?.trim() || 'https://open.bigmodel.cn/api/paas/v4'),
      model: opts.model?.trim() || defaultModelFor('zhipu', feature === 'vision' ? 'glm-4v-flash' : 'glm-4.7-flash'),
      apiKey: resolved.key,
    };
  }
  return {
    id,
    label: 'DeepSeek',
    baseUrl: trimSlash(process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com'),
    model: opts.model?.trim() || defaultModelFor('deepseek', 'deepseek-flash'),
    apiKey: resolved.key,
  };
}

/** 默认对话提供方：优先免费的智谱 GLM，其次 DeepSeek */
export function defaultProvider(): AiProviderId {
  if (providerRuntime('zhipu', { feature: 'chat', tier: 'normal' })) return 'zhipu';
  if (providerRuntime('deepseek', { feature: 'chat', tier: 'normal' })) return 'deepseek';
  return 'zhipu';
}

export function listProviders(): AiProviderInfo[] {
  return (['zhipu', 'deepseek'] as const).map((id) => {
    const rt = providerRuntime(id, { feature: 'chat', tier: 'normal' });
    return {
      id,
      label: rt?.label ?? (id === 'zhipu' ? '智谱 GLM' : 'DeepSeek'),
      model: rt?.model ?? (id === 'zhipu' ? 'glm-4.7-flash' : 'deepseek-flash'),
      configured: Boolean(rt),
    };
  });
}

/** 桥牌助教系统提示词：要求结论先行、简洁、不编造 */
export const BRIDGE_AI_SYSTEM_PROMPT = `你是一位桥牌复盘助教，帮助牌手看懂牌局与叫牌/做庄/防守思路。
规则：
1. 先给结论，再给要点；用简明中文，分点编号，避免空话套话。
2. 只依据提供的 PBN 牌局数据与上下文；牌张用标准记号（如 ♠A、♥K、♦Q、♣J），墩数/点力/局况如不确定要明确说明不确定，不要编造。
3. 涉及双明手结论时，注明「双明手视角」；区分「实战记录」与「建议/推演」。
4. 回答控制在 300 字以内，除非用户要求展开。`;

export async function chatComplete(input: {
  provider: AiProviderId;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** 调用方等级，用于选择对应 DeepSeek Key（normal / vip） */
  tier?: AiAccessTier;
  /** 指定模型（需由调用方先做权限校验） */
  model?: string;
}): Promise<{ content: string; model: string; provider: AiProviderId; label: string }> {
  const rt = providerRuntime(input.provider, { feature: 'chat', tier: input.tier ?? 'normal', model: input.model });
  if (!rt) {
    throw new AiError(
      'NO_AI_CONFIG',
      '服务端还没有配置该 AI 提供方的 API Key（智谱 GLM：ZHIPU_CHAT_API_KEY；DeepSeek：DEEPSEEK_CHAT_NORMAL_API_KEY / DEEPSEEK_CHAT_VIP_API_KEY）。',
      400,
    );
  }
  const url = `${rt.baseUrl}/chat/completions`;
  // DeepSeek flash 是推理模型：默认会先输出大量 reasoning_content，
  // 若 token 预算被思考吃光，content 会为空（finish_reason=length）。
  // 桥牌点评需要快速给出正文，默认关闭深度思考（可用 DEEPSEEK_THINKING=on 打开）。
  const allowThinking = input.provider === 'deepseek' && process.env.DEEPSEEK_THINKING?.trim() === 'on';
  const maxTokens = Math.min(Math.max(input.maxTokens ?? 1200, 256), 4096);

  const request = async (withThinkingDisabled: boolean) => {
    const payload: Record<string, unknown> = {
      model: rt.model,
      messages: input.messages,
      temperature: input.temperature ?? 0.4,
      max_tokens: maxTokens,
      stream: false,
    };
    if (input.provider === 'deepseek' && withThinkingDisabled) {
      payload.thinking = { type: 'disabled' };
    }
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rt.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(input.timeoutMs ?? 45_000),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new AiError('MODEL_TIMEOUT', '模型响应超时，请稍后重试。', 504);
      }
      throw new AiError('MODEL_UNREACHABLE', `无法连接模型服务：${error instanceof Error ? error.message : String(error)}`, 502);
    }
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      let detail = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        const msg = typeof j.error === 'string' ? j.error : j.error?.message || j.message;
        if (msg) detail = msg;
      } catch {
        /* ignore */
      }
      console.warn(`[ai] ${input.provider} HTTP ${res.status}: ${detail.slice(0, 240)}`);
      const status = res.status === 401 || res.status === 403 ? 401 : res.status === 429 ? 429 : 502;
      if (res.status === 402) {
        throw new AiError('MODEL_BILLING', '模型账户余额或额度不足（HTTP 402），请切换其他模型或联系站点管理员充值。', status);
      }
      if (res.status === 401 || res.status === 403) {
        throw new AiError('MODEL_AUTH', `模型接口鉴权失败（HTTP ${res.status}）。`, status);
      }
      const code = res.status === 429 ? 'MODEL_RATE_LIMITED' : 'MODEL_ERROR';
      throw new AiError(code, `模型调用失败（HTTP ${res.status}）：${detail.slice(0, 240)}`, status);
    }
    let json: {
      choices?: { message?: { content?: string | null; reasoning_content?: string | null }; finish_reason?: string }[];
    };
    try {
      json = JSON.parse(text) as typeof json;
    } catch {
      throw new AiError('BAD_MODEL_OUTPUT', '模型返回了无法解析的内容。', 502);
    }
    const choice = json.choices?.[0];
    const raw = choice?.message?.content ?? '';
    const content = (typeof raw === 'string' ? raw : '').trim();
    return { content, finishReason: choice?.finish_reason ?? '', hasReasoning: Boolean(choice?.message?.reasoning_content?.trim()) };
  };

  const first = await request(input.provider === 'deepseek' && !allowThinking);
  if (first.content) {
    return { content: first.content, model: rt.model, provider: rt.id, label: rt.label };
  }
  // 极端情况下仍为空（如服务端忽略 thinking 参数且思考耗尽预算）：重试一次关闭思考
  let result = first;
  if (input.provider === 'deepseek' && !allowThinking && first.finishReason !== 'content_filter') {
    result = await request(true);
    if (result.content) {
      return { content: result.content, model: rt.model, provider: rt.id, label: rt.label };
    }
  }
  if (result.finishReason === 'content_filter') {
    throw new AiError('MODEL_CONTENT_FILTERED', '模型因内容策略未返回文本，请调整提问后重试。', 502);
  }
  if (result.finishReason === 'length') {
    throw new AiError('MODEL_TRUNCATED', '模型思考过长、输出被长度限制截断，没有生成正文，请重试或缩短问题。', 502);
  }
  if (result.hasReasoning) {
    throw new AiError('MODEL_NO_CONTENT', '模型只返回了思考过程、没有输出正文，请重试。', 502);
  }
  throw new AiError('BAD_MODEL_OUTPUT', '模型没有返回文本内容（可能触发了内容策略或额度限制），请重试。', 502);
}


const AI_FALLBACK_CODES = new Set(['MODEL_BILLING', 'MODEL_AUTH', 'MODEL_RATE_LIMITED', 'MODEL_UNREACHABLE']);

export interface ChatFallbackInfo {
  provider: AiProviderId;
  label: string;
  code: string;
}

/** 首选模型因余额/鉴权/限流/网络不可用时，自动切换到另一个已配置模型（可受权限约束） */
export async function chatCompleteWithFallback(input: {
  provider: AiProviderId;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  tier?: AiAccessTier;
  model?: string;
  /** 是否允许回退到某个提供方（默认全部允许） */
  canUse?: (provider: AiProviderId) => boolean;
  /** 回退到某个提供方时应使用的模型 */
  modelFor?: (provider: AiProviderId) => string | undefined;
}): Promise<{ content: string; model: string; provider: AiProviderId; label: string; fallbackFrom?: ChatFallbackInfo }> {
  const tier = input.tier ?? 'normal';
  try {
    return await chatComplete(input);
  } catch (error) {
    if (!(error instanceof AiError) || !AI_FALLBACK_CODES.has(error.code)) throw error;
    const preferredLabel =
      providerRuntime(input.provider, { feature: 'chat', tier })?.label ?? (input.provider === 'zhipu' ? '智谱 GLM' : 'DeepSeek');
    const candidates: AiProviderId[] = [];
    const preferredDefault = defaultProvider();
    if (preferredDefault !== input.provider) candidates.push(preferredDefault);
    for (const id of ['zhipu', 'deepseek'] as const) {
      if (id !== input.provider && !candidates.includes(id)) candidates.push(id);
    }
    const fallbackId = candidates.find((id) => {
      if (input.canUse && !input.canUse(id)) return false;
      return Boolean(providerRuntime(id, { feature: 'chat', tier, model: input.modelFor?.(id) }));
    });
    if (!fallbackId) throw error;
    console.warn(`[ai] ${input.provider} failed (${error.code}), falling back to ${fallbackId}`);
    const result = await chatComplete({ ...input, provider: fallbackId, model: input.modelFor?.(fallbackId) });
    return {
      ...result,
      fallbackFrom: { provider: input.provider, label: preferredLabel, code: error.code },
    };
  }
}
