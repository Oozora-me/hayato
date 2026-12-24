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
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rt.apiKey}`,
      },
      body: JSON.stringify({
        model: rt.model,
        messages: input.messages,
        temperature: input.temperature ?? 0.4,
        max_tokens: Math.min(input.maxTokens ?? 900, 2048),
        stream: false,
      }),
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
    const status = res.status === 401 || res.status === 403 ? 401 : res.status === 429 ? 429 : 502;
    const code = res.status === 429 ? 'MODEL_RATE_LIMITED' : res.status === 401 || res.status === 403 ? 'MODEL_AUTH' : 'MODEL_ERROR';
    throw new AiError(code, `模型调用失败（HTTP ${res.status}）：${detail.slice(0, 240)}`, status);
  }
  let json: {
    choices?: { message?: { content?: string | null } }[];
  };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new AiError('BAD_MODEL_OUTPUT', '模型返回了无法解析的内容。', 502);
  }
  const raw = json.choices?.[0]?.message?.content ?? '';
  const content = (typeof raw === 'string' ? raw : '').trim();
  if (!content) throw new AiError('BAD_MODEL_OUTPUT', '模型没有返回文本内容（可能触发了内容策略或额度耗尽），请重试。', 502);
  return { content, model: rt.model, provider: rt.id, label: rt.label };
}
