import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'bd_admin';
const SESSION_TTL_SECONDS = 7 * 24 * 3600;
export const DEFAULT_ADMIN_PASSWORD = 'bridge-admin';

export function adminPassword(): string {
  return process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim() ? process.env.ADMIN_PASSWORD : DEFAULT_ADMIN_PASSWORD;
}

export function isDefaultPassword(): boolean {
  return adminPassword() === DEFAULT_ADMIN_PASSWORD;
}

function secret(): string {
  return process.env.ADMIN_SECRET && process.env.ADMIN_SECRET.trim()
    ? process.env.ADMIN_SECRET
    : createHash('sha256').update(`bridgedeck-session:${adminPassword()}`).digest('hex');
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function checkAdminPassword(input: string): boolean {
  const a = createHash('sha256').update(input ?? '').digest();
  const b = createHash('sha256').update(adminPassword()).digest();
  return timingSafeEqual(a, b);
}

export function createSessionToken(nowSeconds = Math.floor(Date.now() / 1000)): string {
  const exp = nowSeconds + SESSION_TTL_SECONDS;
  const payload = `admin.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [role, expRaw, sig] = parts;
  if (role !== 'admin') return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < nowSeconds) return false;
  const expected = sign(`${role}.${expRaw}`);
  const a = Buffer.from(sig!, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** 服务端组件 / 路由处理器中判断当前请求是否是管理员 */
export async function isAdmin(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    secure: process.env.COOKIE_SECURE === '1',
  };
}
