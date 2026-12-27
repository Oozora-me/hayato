import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/server/api';
import { getCurrentUser } from '@/lib/server/auth';
import {
  AiError,
  BRIDGE_AI_SYSTEM_PROMPT,
  chatCompleteWithFallback,
  defaultProvider,
  listProviders,
  type AiProviderId,
  type ChatMessage,
} from '@/lib/server/ai';
import {
  aiTierLabel,
  getAiPolicySettings,
  getQuotaView,
  listModelsFor,
  releaseAiQuota,
  reserveAiQuota,
  resolveAiActor,
  resolveAllowedModel,
  switchAiQuotaProvider,
  type QuotaTicket,
} from '@/lib/server/ai-policy';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

export const maxDuration = 60;

const schema = z.object({
  provider: z.enum(['zhipu', 'deepseek']).optional(),
  /** 指定模型 ID（需在服务端允许目录内） */
  model: z.string().trim().max(80).optional(),
  /** 当前牌局 PBN（会放在 system 消息里，不占用户消息） */
  boardPbn: z.string().max(24_000).optional(),
  /** 额外补充上下文：当前第几张、候选牌双明手结果等 */
  context: z.string().max(8000).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1, '缺少对话内容')
    .max(24, '对话轮次过多，请清理后重试'),
});

export async function GET(request: Request) {
  const user = await getCurrentUser();
  const actor = resolveAiActor(user, clientIp(request));
  const settings = getAiPolicySettings();
  const options = listModelsFor('chat', actor.tier, settings);
  const defaultOption = options.find((m) => m.configured) ?? options[0] ?? null;
  return NextResponse.json({
    ok: true,
    tier: actor.tier,
    tierLabel: aiTierLabel(actor.tier),
    models: options,
    defaultModel: defaultOption ? defaultOption.id : null,
    quota: getQuotaView(actor, 'chat', settings),
    // 兼容旧版接口结构
    providers: listProviders(),
    defaultProvider: defaultProvider(),
  });
}

export async function POST(request: Request) {
  let ticket: QuotaTicket | null = null;
  try {
    const user = await getCurrentUser();
    const actor = resolveAiActor(user, clientIp(request));

    const body = (await request.json().catch(() => null)) as unknown;
    if (body === null) return apiError('请求格式不正确');
    const input = schema.parse(body);

    if (hitRateLimit(`ai:${clientIp(request)}`, 30, 10 * 60 * 1000)) {
      return apiError('AI 调用太频繁了，请稍后再试', 429);
    }

    const settings = getAiPolicySettings();
    const resolved = resolveAllowedModel('chat', actor.tier, settings, {
      provider: input.provider,
      model: input.model,
    });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.code, message: resolved.message }, { status: resolved.status });
    }
    let chosen = resolved.option;
    let downgradedFromDeepseek = false;

    let reserved = reserveAiQuota({ actor, feature: 'chat', provider: chosen.provider, settings });
    // 全站 DeepSeek 分功能/总上限达到后，统一降级到智谱 GLM 继续回答，而不是直接报错
    if (!reserved.ok && chosen.provider === 'deepseek' && reserved.fallbackTo === 'zhipu') {
      const fallback = listModelsFor('chat', actor.tier, settings).find((m) => m.provider === 'zhipu' && m.configured);
      if (fallback) {
        const retried = reserveAiQuota({ actor, feature: 'chat', provider: 'zhipu', settings });
        if (retried.ok) {
          downgradedFromDeepseek = true;
          chosen = fallback;
          reserved = retried;
        } else {
          return NextResponse.json({ error: retried.code, message: retried.message }, { status: retried.status });
        }
      }
    }
    if (!reserved.ok) {
      return NextResponse.json({ error: reserved.code, message: reserved.message }, { status: reserved.status });
    }
    ticket = reserved.ticket;

    const systemParts = [BRIDGE_AI_SYSTEM_PROMPT];
    if (input.boardPbn?.trim()) {
      systemParts.push(`【当前牌局 PBN】\n${input.boardPbn.trim()}`);
    }
    if (input.context?.trim()) {
      systemParts.push(`【当前局面补充】\n${input.context.trim()}`);
    }

    const messages: ChatMessage[] = [
      { role: 'system', content: systemParts.join('\n\n') },
      ...input.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    // 回退时只能切到当前访问者有权使用且已配置的提供方
    const allowed = listModelsFor('chat', actor.tier, settings);
    const canUse = (id: AiProviderId) =>
      !(downgradedFromDeepseek && id === 'deepseek') && allowed.some((m) => m.provider === id && m.configured);
    const modelFor = (id: AiProviderId) => allowed.find((m) => m.provider === id && m.configured)?.model;

    const result = await chatCompleteWithFallback({
      provider: chosen.provider,
      model: chosen.model,
      tier: actor.tier,
      messages,
      canUse,
      modelFor,
    });
    ticket = null;
    if (result.provider !== chosen.provider) {
      switchAiQuotaProvider(reserved.ticket, result.provider);
    }

    return NextResponse.json({
      ok: true,
      content: result.content,
      provider: result.provider,
      providerLabel: result.label,
      model: result.model,
      fallbackFrom:
        result.fallbackFrom ??
        (downgradedFromDeepseek ? { provider: 'deepseek', label: 'DeepSeek', code: 'GLOBAL_QUOTA_EXCEEDED' } : null),
      quota: getQuotaView(actor, 'chat', settings),
    });
  } catch (error) {
    if (ticket) {
      releaseAiQuota(ticket);
      ticket = null;
    }
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    if (error instanceof AiError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    return apiError(error instanceof Error ? error.message : 'AI 调用失败', 500);
  }
}
