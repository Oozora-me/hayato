import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { normalizePath, recordPageView, visitorHash } from '@/lib/server/analytics';
import { getCurrentUser } from '@/lib/server/auth';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

const schema = z.object({
  path: z.string().max(300),
  referrer: z.string().max(500).optional().default(''),
});

/** 页面访问埋点（公开，按 IP 限流，不保存原始 IP/UA） */
export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    if (hitRateLimit(`analytics:${ip}`, 120, 60 * 1000)) {
      return NextResponse.json({ ok: true, skipped: true });
    }
    const body = schema.parse(await request.json());
    const path = normalizePath(body.path);
    if (path.startsWith('/admin') || path.startsWith('/api')) {
      return NextResponse.json({ ok: true, skipped: true });
    }
    const ua = request.headers.get('user-agent') ?? '';
    // 登录用户由服务端会话识别（不信任前端传入的身份），用于后台查看谁在活跃
    const user = await getCurrentUser().catch(() => null);
    recordPageView({ path, referrer: body.referrer ?? '', visitor: visitorHash(ip, ua), userId: user?.id ?? null });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error), 500);
  }
}
