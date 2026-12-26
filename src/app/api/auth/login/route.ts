import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { USER_SESSION_COOKIE, userSessionCookieOptions } from '@/lib/server/auth';
import { verifyCaptcha } from '@/lib/server/captcha';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { authenticateUser, createSession } from '@/lib/server/users';

const schema = z.object({
  identifier: z.string().trim().min(1, '请输入用户名或手机号').max(80),
  password: z.string().min(1, '请输入密码').max(200),
  captchaId: z.string().optional(),
  captchaAnswer: z.string().optional(),
});

interface FailureState {
  count: number;
  last: number;
}

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, FailureState>();

function currentFailures(key: string, now = Date.now()): number {
  const state = failures.get(key);
  if (!state) return 0;
  if (now - state.last > FAILURE_WINDOW_MS) {
    failures.delete(key);
    return 0;
  }
  return state.count;
}

function recordFailure(key: string): number {
  const now = Date.now();
  const prev = currentFailures(key, now);
  const next = prev + 1;
  failures.set(key, { count: next, last: now });
  if (failures.size > 5000) {
    for (const [k, v] of failures) if (now - v.last > FAILURE_WINDOW_MS) failures.delete(k);
  }
  return next;
}

function shouldRequireCaptcha(keys: { ip: string; account: string }): boolean {
  return currentFailures(keys.account) >= 3 || currentFailures(keys.ip) >= 8;
}

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    if (hitRateLimit(`login:ip:${ip}`, 80, 10 * 60 * 1000)) {
      return apiError('登录尝试过于频繁，请稍后再试', 429);
    }
    const input = schema.parse(await request.json());
    const keys = { ip: `login:ip:${ip}`, account: `login:acct:${input.identifier.trim().toLowerCase()}` };
    const needCaptcha = shouldRequireCaptcha(keys);
    if (needCaptcha || (input.captchaId && input.captchaAnswer)) {
      if (!input.captchaId || !input.captchaAnswer || !verifyCaptcha(input.captchaId, input.captchaAnswer)) {
        return NextResponse.json(
          { error: needCaptcha ? '请输入正确的图形验证码' : '图形验证码不正确或已过期，请刷新后重试', captchaRequired: true },
          { status: 400 },
        );
      }
    }
    try {
      const user = authenticateUser(input.identifier, input.password);
      failures.delete(keys.account);
      const session = createSession(user.id, { ip, userAgent: request.headers.get('user-agent') ?? '' });
      const response = NextResponse.json({
        ok: true,
        user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
      });
      response.cookies.set(USER_SESSION_COOKIE, session.token, userSessionCookieOptions());
      return response;
    } catch (error) {
      const message = errorMessage(error);
      if (message.includes('禁用')) {
        return NextResponse.json({ error: message, captchaRequired: needCaptcha }, { status: 403 });
      }
      recordFailure(keys.account);
      recordFailure(keys.ip);
      return NextResponse.json(
        { error: message, captchaRequired: shouldRequireCaptcha(keys) },
        { status: 401 },
      );
    }
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
