import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/server/api';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { parseScreenshot, VisionError } from '@/lib/server/vision';
import { resolveVisionConfig } from '@/lib/server/vision-config';

export const maxDuration = 120;

const schema = z.object({
  image: z.string().min(32).max(14_000_000),
  apiKey: z.string().trim().max(600).optional(),
  baseUrl: z.string().trim().max(400).optional(),
  model: z.string().trim().max(120).optional(),
});

/** 查询服务端是否内置了视觉模型（前端据此显示「已启用内置模型」） */
export async function GET() {
  const builtin = Boolean(process.env.VISION_API_KEY?.trim());
  return NextResponse.json({
    ok: true,
    builtin,
    model: builtin ? (process.env.VISION_MODEL?.trim() || '') : '',
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('请求格式不正确');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? '参数不正确');
  const { image } = parsed.data;
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(image)) {
    return apiError('请上传 PNG / JPG / WebP 格式的截图');
  }

  const resolved = resolveVisionConfig({
    clientKey: parsed.data.apiKey,
    clientBaseUrl: parsed.data.baseUrl,
    clientModel: parsed.data.model,
    envKey: process.env.VISION_API_KEY,
    envBaseUrl: process.env.VISION_BASE_URL,
    envModel: process.env.VISION_MODEL,
  });
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.code, message: resolved.message }, { status: 400 });
  }
  const { config } = resolved;
  if (config.builtin && hitRateLimit(`vision:${clientIp(request)}`, 12, 10 * 60 * 1000)) {
    return apiError('截图识别太频繁了，请稍后再试，或在「模型设置」里填写自己的 API Key', 429);
  }

  try {
    const result = await parseScreenshot({
      image,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof VisionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: 'INTERNAL_ERROR', message: error instanceof Error ? error.message : '识别失败' },
      { status: 500 },
    );
  }
}
