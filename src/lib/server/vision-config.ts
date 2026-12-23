export const NO_VISION_CONFIG_MESSAGE =
  '还没有配置视觉模型。展开下方「模型设置」填写任意兼容 OpenAI Chat Completions 的视觉模型接口（如通义千问 qwen-vl-max、智谱 glm-4v、豆包 doubao-vision、OpenAI gpt-4o 等）的地址、模型名和 API Key 即可识别。';

export interface VisionConfigInput {
  clientKey?: string;
  clientBaseUrl?: string;
  clientModel?: string;
  envKey?: string;
  envBaseUrl?: string;
  envModel?: string;
}

export interface ResolvedVisionConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  /** 是否使用服务端内置模型 */
  builtin: boolean;
}

export type VisionConfigResult =
  | { ok: true; config: ResolvedVisionConfig }
  | { ok: false; code: 'NO_VISION_CONFIG'; message: string };

/**
 * 视觉模型配置选择：
 * - 用户填写了自己的 API Key：完全按用户的地址/模型走；
 * - 未填写 Key 且服务端配置了内置模型：固定复用服务端地址/模型（忽略客户端残留的默认值）；
 * - 两者都没有：返回未配置提示。
 */
export function resolveVisionConfig(input: VisionConfigInput): VisionConfigResult {
  const clientKey = input.clientKey?.trim() ?? '';
  const envKey = input.envKey?.trim() ?? '';
  if (clientKey) {
    return {
      ok: true,
      config: {
        apiKey: clientKey,
        baseUrl: input.clientBaseUrl?.trim() || undefined,
        model: input.clientModel?.trim() || undefined,
        builtin: false,
      },
    };
  }
  if (envKey) {
    return {
      ok: true,
      config: {
        apiKey: envKey,
        baseUrl: input.envBaseUrl?.trim() || undefined,
        model: input.envModel?.trim() || undefined,
        builtin: true,
      },
    };
  }
  return { ok: false, code: 'NO_VISION_CONFIG', message: NO_VISION_CONFIG_MESSAGE };
}
