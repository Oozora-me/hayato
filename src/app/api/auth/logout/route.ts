import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { clearCookieOptions, LEGACY_ADMIN_COOKIE, USER_SESSION_COOKIE } from '@/lib/server/auth';
import { revokeSession } from '@/lib/server/users';

export async function POST() {
  const store = await cookies();
  const token = store.get(USER_SESSION_COOKIE)?.value;
  if (token) revokeSession(token);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(USER_SESSION_COOKIE, '', clearCookieOptions());
  response.cookies.set(LEGACY_ADMIN_COOKIE, '', clearCookieOptions());
  return response;
}
