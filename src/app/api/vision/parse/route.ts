import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/server/api';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { parseScreenshot, VisionError } from '@/lib/server/vision';

export const maxDuration = 120;

const schema = z.object({
  image: z.string().min(32).max(14_000_000),
  apiKey: z.string().trim().max(600).optional(),
  baseUrl: z.string().trim().max(400).optional(),
  model: z.string().trim().max(120).optional(),
});

const NO_CONFIG_MESSAGE =
  '还没有配置视觉模型。展开下方「模型设置」填写任意兼容 OpenAI Chat Completions 的视觉模型接口（如通义千问 qwen-vl-max、智谱 glm-4v、豆包 doubao-vision、OpenAI gpt-4o 等）的地址、模型名和 API Key 即可识别。';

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

  const clientKey = parsed.data.apiKey?.trim() ?? '';
  const envKey = process.env.VISION_API_KEY?.trim() ?? '';
  const envBaseUrl = process.env.VISION_BASE_URL?.trim() || undefined;
  const envModel = process.env.VISION_MODEL?.trim() || undefined;

  let apiKey = clientKey;
  let baseUrl = parsed.data.baseUrl?.trim() || undefined;
  let model = parsed.data.model?.trim() || undefined;
  if (!apiKey) {
    // 服务端已配置视觉模型时直接复用（按 IP 限流，避免被匿名刷额度）；否则要求用户填写自己的 Key
    if (envKey) {
      if (hitRateLimit(`vision:${clientIp(request)}`, 12, 10 * 60 * 1000)) {
        return apiError('截图识别太频繁了，请稍后再试，或在「模型设置」里填写自己的 API Key', 429);
      }
      apiKey = envKey;
      // 使用内置模型时固定走服务端配置，忽略客户端残留的默认地址/模型
      baseUrl = envBaseUrl;
      model = envModel;
    } else {
      return NextResponse.json({ error: 'NO_VISION_CONFIG', message: NO_CONFIG_MESSAGE }, { status: 400 });
    }
  }

  try {
    const result = await parseScreenshot({ image, apiKey, baseUrl, model });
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
