import { createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { resolveSession, type SessionUser } from './users';
import type { Viewer } from './access';

/** 旧版管理员密码会话 Cookie 名称（仅用于清理历史残留，不再作为登录凭据） */
export const LEGACY_ADMIN_COOKIE = 'bd_admin';
/** 普通用户登录会话 Cookie */
export const USER_SESSION_COOKIE = 'hayato_session';
const USER_COOKIE_MAX_AGE = 30 * 24 * 3600;
export const DEFAULT_ADMIN_PASSWORD = 'bridge-admin';

export function adminPassword(): string {
  return process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim() ? process.env.ADMIN_PASSWORD : DEFAULT_ADMIN_PASSWORD;
}

export function isDefaultPassword(): boolean {
  return adminPassword() === DEFAULT_ADMIN_PASSWORD;
}

export function checkAdminPassword(input: string): boolean {
  const a = createHash('sha256').update(input ?? '').digest();
  const b = createHash('sha256').update(adminPassword()).digest();
  return timingSafeEqual(a, b);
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

/** 当前访问者视角（供可见性判断与页面渲染使用）：只认真实账号会话，旧版 bd_admin Cookie 不再生效 */
export async function getViewer(): Promise<Viewer> {
  const user = await getCurrentUser();
  return {
    userId: user?.id ?? null,
    isAdmin: user?.role === 'admin',
  };
}

export async function isAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  return user?.role === 'admin';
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
