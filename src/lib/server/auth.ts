import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { resolveSession, type SessionUser } from './users';
import type { Viewer } from './access';

/** 旧版管理员密码会话 Cookie（保留作为应急入口） */
export const SESSION_COOKIE = 'bd_admin';
/** 普通用户登录会话 Cookie */
export const USER_SESSION_COOKIE = 'hayato_session';
const LEGACY_SESSION_TTL_SECONDS = 7 * 24 * 3600;
const USER_COOKIE_MAX_AGE = 30 * 24 * 3600;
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
  const exp = nowSeconds + LEGACY_SESSION_TTL_SECONDS;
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

/** 旧版管理员密码会话是否有效（/admin 密码应急登录） */
export async function isLegacyAdmin(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

const loadSessionUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(USER_SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    return resolveSession(token);
  } catch {
    return null;
  }
});

/** 当前登录用户（未登录 / 会话过期 / 被禁用均返回 null） */
export async function getCurrentUser(): Promise<SessionUser | null> {
  return loadSessionUser();
}

/** 当前访问者视角（供可见性判断与页面渲染使用） */
export async function getViewer(): Promise<Viewer> {
  const user = await getCurrentUser();
  const legacy = await isLegacyAdmin();
  return {
    userId: user?.id ?? null,
    isAdmin: legacy || user?.role === 'admin',
  };
}

export async function isAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  if (user?.role === 'admin') return true;
  return isLegacyAdmin();
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: LEGACY_SESSION_TTL_SECONDS,
    secure: process.env.COOKIE_SECURE === '1',
  };
}

export function userSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: USER_COOKIE_MAX_AGE,
    secure: process.env.COOKIE_SECURE === '1',
  };
}

export function clearCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
    secure: process.env.COOKIE_SECURE === '1',
  };
}
