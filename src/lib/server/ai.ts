/**
 * 服务端 AI 调用：复用 bridge-bidding-assistant 里的可用模型（智谱 GLM / DeepSeek）。
 * Key 只从服务端环境变量读取，绝不返回给浏览器。
 */
export type AiProviderId = 'zhipu' | 'deepseek';

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  model: string;
  configured: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ProviderRuntime {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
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

export function providerRuntime(id: AiProviderId): ProviderRuntime | null {
  if (id === 'zhipu') {
    const apiKey = process.env.ZHIPU_API_KEY?.trim() ?? '';
    if (!apiKey) return null;
    return {
      id,
      label: '智谱 GLM',
      baseUrl: trimSlash(process.env.ZHIPU_BASE_URL?.trim() || 'https://open.bigmodel.cn/api/paas/v4'),
      model: defaultModelFor('zhipu', 'GLM-4-Flash'),
      apiKey,
    };
  }
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() ?? '';
  if (!apiKey) return null;
  return {
    id,
    label: 'DeepSeek',
    baseUrl: trimSlash(process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com'),
    model: defaultModelFor('deepseek', 'deepseek-flash'),
    apiKey,
  };
}

export function defaultProvider(): AiProviderId {
  const env = process.env.AI_DEFAULT_PROVIDER?.trim();
  if (env === 'deepseek' && providerRuntime('deepseek')) return 'deepseek';
  if (providerRuntime('zhipu')) return 'zhipu';
  if (providerRuntime('deepseek')) return 'deepseek';
  return 'zhipu';
}

export function listProviders(): AiProviderInfo[] {
  return (['zhipu', 'deepseek'] as const).map((id) => {
    const rt = providerRuntime(id);
    return {
      id,
      label: rt?.label ?? (id === 'zhipu' ? '智谱 GLM' : 'DeepSeek'),
      model: rt?.model ?? (id === 'zhipu' ? 'GLM-4-Flash' : 'deepseek-flash'),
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
}): Promise<{ content: string; model: string; provider: AiProviderId; label: string }> {
  const rt = providerRuntime(input.provider);
  if (!rt) {
    throw new AiError(
      'NO_AI_CONFIG',
      '服务端还没有配置该 AI 提供方的 API Key（ZHIPU_API_KEY / DEEPSEEK_API_KEY）。',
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

/** 首选模型因余额/鉴权/限流/网络不可用时，自动切换到另一个已配置模型 */
export async function chatCompleteWithFallback(input: {
  provider: AiProviderId;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<{ content: string; model: string; provider: AiProviderId; label: string; fallbackFrom?: ChatFallbackInfo }> {
  try {
    return await chatComplete(input);
  } catch (error) {
    if (!(error instanceof AiError) || !AI_FALLBACK_CODES.has(error.code)) throw error;
    const preferredLabel = providerRuntime(input.provider)?.label ?? (input.provider === 'zhipu' ? '智谱 GLM' : 'DeepSeek');
    const candidates: AiProviderId[] = [];
    const preferredDefault = defaultProvider();
    if (preferredDefault !== input.provider) candidates.push(preferredDefault);
    for (const id of ['zhipu', 'deepseek'] as const) {
      if (id !== input.provider && !candidates.includes(id)) candidates.push(id);
    }
    const fallbackId = candidates.find((id) => providerRuntime(id));
    if (!fallbackId) throw error;
    console.warn(`[ai] ${input.provider} failed (${error.code}), falling back to ${fallbackId}`);
    const result = await chatComplete({ ...input, provider: fallbackId });
    return {
      ...result,
      fallbackFrom: { provider: input.provider, label: preferredLabel, code: error.code },
    };
  }
}
