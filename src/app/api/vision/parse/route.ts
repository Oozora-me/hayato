import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/server/api';
import { getCurrentUser } from '@/lib/server/auth';
import { AiError, providerRuntime } from '@/lib/server/ai';
import {
  aiTierLabel,
  getAiPolicySettings,
  getQuotaView,
  listModelsFor,
  releaseAiQuota,
  reserveAiQuota,
  resolveAiActor,
  resolveAllowedModel,
  type QuotaTicket,
} from '@/lib/server/ai-policy';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { parseScreenshot, VisionError } from '@/lib/server/vision';
import { resolveVisionConfig } from '@/lib/server/vision-config';

export const maxDuration = 120;

const schema = z.object({
  image: z.string().min(32).max(14_000_000),
  /** 用户自带 Key：走自定义接口，不消耗站点额度 */
  apiKey: z.string().trim().max(600).optional(),
  baseUrl: z.string().trim().max(400).optional(),
  /** 模型名：内置路径下需在允许目录内；自定义 Key 路径下为透传模型名 */
  model: z.string().trim().max(120).optional(),
  provider: z.enum(['zhipu', 'deepseek']).optional(),
});

/** 查询当前访问者可用的视觉模型与剩余额度（前端据此展示模型选择） */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  const actor = resolveAiActor(user, clientIp(request));
  const settings = getAiPolicySettings();
  const options = listModelsFor('vision', actor.tier, settings);
  const defaultOption = options.find((m) => m.configured) ?? options[0] ?? null;
  return NextResponse.json({
    ok: true,
    tier: actor.tier,
    tierLabel: aiTierLabel(actor.tier),
    // 兼容旧字段：是否存在可用的服务端内置视觉模型
    builtin: options.some((m) => m.configured),
    model: defaultOption?.model ?? '',
    models: options,
    defaultModel: defaultOption?.id ?? null,
    quota: getQuotaView(actor, 'vision', settings),
  });
}

export async function POST(request: Request) {
  let ticket: QuotaTicket | null = null;
  try {
    const user = await getCurrentUser();
    const actor = resolveAiActor(user, clientIp(request));

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError('请求格式不正确');
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? '参数不正确');
    const { image, apiKey, baseUrl, model, provider } = parsed.data;
    if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(image)) {
      return apiError('请上传 PNG / JPG / WebP 格式的截图');
    }

    // 1) 用户填写了自己的视觉模型 Key：按用户自己的接口与模型走，不消耗站点额度
    if (apiKey?.trim()) {
      if (hitRateLimit(`vision-custom:${clientIp(request)}`, 60, 10 * 60 * 1000)) {
        return apiError('截图识别太频繁了，请稍后再试', 429);
      }
      const resolved = resolveVisionConfig({
        clientKey: apiKey,
        clientBaseUrl: baseUrl,
        clientModel: model,
      });
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.code, message: resolved.message }, { status: 400 });
      }
      const result = await parseScreenshot({
        image,
        apiKey: resolved.config.apiKey,
        baseUrl: resolved.config.baseUrl,
        model: resolved.config.model,
      });
      return NextResponse.json({ ok: true, ...result, builtin: false });
    }

    // 2) 站点内置视觉模型：按访问者等级校验可选模型与每日额度
    const settings = getAiPolicySettings();
    const resolved = resolveAllowedModel('vision', actor.tier, settings, { provider, model });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.code, message: resolved.message }, { status: resolved.status });
    }
    let option = resolved.option;
    let runtime = providerRuntime(option.provider, { feature: 'vision', tier: actor.tier, model: option.model });
    if (!runtime) {
      return NextResponse.json(
        { error: 'NO_AI_CONFIG', message: `服务端尚未配置 ${option.providerLabel}（${option.label}）的 API Key，请联系站点管理员。` },
        { status: 400 },
      );
    }

    let downgradedFromDeepseek = false;
    let reserved = reserveAiQuota({ actor, feature: 'vision', provider: option.provider, settings });
    // 全站 DeepSeek 分功能/总上限达到后，统一降级到智谱 GLM 继续识别
    if (!reserved.ok) {
      if (option.provider === 'deepseek' && reserved.fallbackTo === 'zhipu') {
        const fallbackOption = listModelsFor('vision', actor.tier, settings).find((m) => m.provider === 'zhipu' && m.configured);
        const fallbackRuntime = fallbackOption
          ? providerRuntime('zhipu', { feature: 'vision', tier: actor.tier, model: fallbackOption.model })
          : null;
        if (fallbackOption && fallbackRuntime) {
          const retried = reserveAiQuota({ actor, feature: 'vision', provider: 'zhipu', settings });
          if (!retried.ok) {
            return NextResponse.json({ error: retried.code, message: retried.message }, { status: retried.status });
          }
          downgradedFromDeepseek = true;
          option = fallbackOption;
          runtime = fallbackRuntime;
          reserved = retried;
        }
      }
      if (!reserved.ok) {
        return NextResponse.json({ error: reserved.code, message: reserved.message }, { status: reserved.status });
      }
    }
    ticket = reserved.ticket;

    const result = await parseScreenshot({
      image,
      apiKey: runtime.apiKey,
      baseUrl: runtime.baseUrl,
      model: runtime.model,
    });
    ticket = null;
    return NextResponse.json({
      ok: true,
      ...result,
      provider: option.provider,
      providerLabel: option.providerLabel,
      fallbackFrom: downgradedFromDeepseek
        ? { provider: 'deepseek', label: 'DeepSeek', code: 'GLOBAL_QUOTA_EXCEEDED' }
        : null,
      builtin: true,
      quota: getQuotaView(actor, 'vision', settings),
    });
  } catch (error) {
    if (ticket) releaseAiQuota(ticket);
    if (error instanceof VisionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    if (error instanceof AiError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: 'INTERNAL_ERROR', message: error instanceof Error ? error.message : '识别失败' },
      { status: 500 },
    );
  }
}
