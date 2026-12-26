import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/server/api';
import {
  AiError,
  BRIDGE_AI_SYSTEM_PROMPT,
  chatCompleteWithFallback,
  defaultProvider,
  listProviders,
  type AiProviderId,
  type ChatMessage,
} from '@/lib/server/ai';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

export const maxDuration = 60;

const schema = z.object({
  provider: z.enum(['zhipu', 'deepseek']).optional(),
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

export async function GET() {
  return NextResponse.json({
    ok: true,
    providers: listProviders(),
    defaultProvider: defaultProvider(),
  });
}

export async function POST(request: Request) {
  try {
    if (hitRateLimit(`ai:${clientIp(request)}`, 30, 10 * 60 * 1000)) {
      return apiError('AI 调用太频繁了，请稍后再试', 429);
    }
    const body = (await request.json()) as unknown;
    const input = schema.parse(body);
    const provider: AiProviderId = input.provider ?? defaultProvider();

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

    const result = await chatCompleteWithFallback({ provider, messages });
    return NextResponse.json({
      ok: true,
      content: result.content,
      provider: result.provider,
      providerLabel: result.label,
      model: result.model,
      fallbackFrom: result.fallbackFrom ?? null,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    if (error instanceof AiError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    return apiError(error instanceof Error ? error.message : 'AI 调用失败', 500);
  }
}
