import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { USER_SESSION_COOKIE, userSessionCookieOptions } from '@/lib/server/auth';
import { verifyCaptcha } from '@/lib/server/captcha';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { createSession, registerUser } from '@/lib/server/users';

const schema = z.object({
  username: z.string().trim().min(2, '用户名至少 2 个字符').max(20, '用户名最多 20 个字符'),
  phone: z.string().trim().min(1, '请填写手机号').max(20),
  password: z.string().min(8, '密码至少 8 位').max(72, '密码请控制在 72 位以内'),
  displayName: z.string().trim().max(30).optional(),
  spaceId: z.number().int().positive().nullable().optional(),
  captchaId: z.string().min(1, '请填写图形验证码'),
  captchaAnswer: z.string().min(1, '请填写图形验证码'),
});

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    if (hitRateLimit(`register:ip:${ip}`, 20, 60 * 60 * 1000)) {
      return apiError('注册请求过于频繁，请稍后再试', 429);
    }
    const input = schema.parse(await request.json());
    if (!verifyCaptcha(input.captchaId, input.captchaAnswer)) {
      return apiError('图形验证码不正确或已过期，请刷新后重试');
    }
    const user = registerUser({
      username: input.username,
      phone: input.phone,
      password: input.password,
      displayName: input.displayName,
      spaceId: input.spaceId ?? null,
    });
    const session = createSession(user.id, { ip, userAgent: request.headers.get('user-agent') ?? '' });
    const response = NextResponse.json({
      ok: true,
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
    });
    response.cookies.set(USER_SESSION_COOKIE, session.token, userSessionCookieOptions());
    return response;
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
