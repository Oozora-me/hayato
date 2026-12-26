import { NextResponse } from 'next/server';
import { apiError, errorMessage } from '@/lib/server/api';
import { checkAdminPassword, clearCookieOptions, LEGACY_ADMIN_COOKIE, USER_SESSION_COOKIE, userSessionCookieOptions } from '@/lib/server/auth';
import { clientIp } from '@/lib/server/rate-limit';
import { createSession, getEmergencyAdminUser } from '@/lib/server/users';

export async function POST(request: Request) {
  let password = '';
  try {
    const body = (await request.json()) as { password?: unknown };
    password = typeof body.password === 'string' ? body.password : '';
  } catch {
    return NextResponse.json({ error: '请求格式不正确' }, { status: 400 });
  }
  if (!checkAdminPassword(password)) {
    return NextResponse.json({ error: '密码不正确' }, { status: 401 });
  }
  try {
    const user = getEmergencyAdminUser();
    if (!user) return apiError('没有可用的管理员账号，请检查内置管理员初始化', 500);
    const session = createSession(user.id, {
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent') ?? '',
    });
    const response = NextResponse.json({
      ok: true,
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
    });
    // 应急密码登录改为签发内置管理员账号的真实用户会话，不再使用无用户的旧版 bd_admin Cookie
    response.cookies.set(USER_SESSION_COOKIE, session.token, userSessionCookieOptions());
    response.cookies.set(LEGACY_ADMIN_COOKIE, '', clearCookieOptions());
    return response;
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
