import { NextResponse } from 'next/server';
import { checkAdminPassword, createSessionToken, SESSION_COOKIE, sessionCookieOptions } from '@/lib/server/auth';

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
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, createSessionToken(), sessionCookieOptions());
  return response;
}
