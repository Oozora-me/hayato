import { NextResponse } from 'next/server';
import { getSetting, setSetting } from '@/lib/server/db';
import { getCurrentUser, getViewer } from '@/lib/server/auth';
import type { Viewer } from '@/lib/server/access';
import type { SessionUser } from '@/lib/server/users';
import { apiError } from '@/lib/server/api';

export interface PracticeAccess {
  requireLogin: boolean;
  allow: 'admins' | 'whitelist' | 'all';
  userIds: number[];
}

export const DEFAULT_PRACTICE_ACCESS: PracticeAccess = { requireLogin: false, allow: 'admins', userIds: [] };

function parseAccess(raw: string | null): PracticeAccess {
  if (!raw) return { ...DEFAULT_PRACTICE_ACCESS, userIds: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<PracticeAccess>;
    const allow = parsed.allow === 'admins' || parsed.allow === 'whitelist' || parsed.allow === 'all' ? parsed.allow : 'admins';
    const userIds = Array.isArray(parsed.userIds) ? parsed.userIds.filter((n): n is number => Number.isInteger(n)) : [];
    const requireLogin = typeof parsed.requireLogin === 'boolean' ? parsed.requireLogin : getSetting('practice_require_login') === '1';
    return { requireLogin, allow, userIds };
  } catch {
    return { ...DEFAULT_PRACTICE_ACCESS, userIds: [] };
  }
}

export function getPracticeAccess(): PracticeAccess {
  const access = parseAccess(getSetting('practice_access'));
  const legacy = getSetting('practice_require_login');
  if (!getSetting('practice_access') && legacy === '1') access.requireLogin = true;
  return access;
}

export function isViewerAllowed(access: PracticeAccess, viewer: Viewer): boolean {
  if (viewer.isAdmin) return true;
  switch (access.allow) {
    case 'all':
      return true;
    case 'whitelist':
      return viewer.userId !== null && access.userIds.includes(viewer.userId);
    case 'admins':
    default:
      return false;
  }
}

export function canUsePractice(viewer: Viewer): boolean {
  return isViewerAllowed(getPracticeAccess(), viewer);
}

export interface PracticeAccessState {
  allowed: boolean;
  requireLogin: boolean;
  loggedIn: boolean;
  llmEnabled: boolean;
}

export function getPracticeAccessState(viewer: Viewer): PracticeAccessState {
  const access = getPracticeAccess();
  return {
    allowed: isViewerAllowed(access, viewer),
    requireLogin: access.requireLogin,
    loggedIn: viewer.userId !== null,
    llmEnabled: getSetting('practice_llm_enabled') === '1',
  };
}

/** 页面守卫：返回访问结果（不抛错）；未开放时页面渲染 403 友好页，需要登录时跳转登录页 */
export async function requirePracticePage(): Promise<{
  state: PracticeAccessState;
  viewer: Viewer;
  user: SessionUser | null;
  denied: 'forbidden' | 'login' | null;
}> {
  const viewer = await getViewer();
  const user = await getCurrentUser();
  const state = getPracticeAccessState(viewer);
  let denied: 'forbidden' | 'login' | null = null;
  if (!state.allowed) denied = 'forbidden';
  else if (state.requireLogin && !user) denied = 'login';
  return { state, viewer, user, denied };
}

/** API 守卫：返回 NextResponse 表示拒绝；返回 null 表示通过 */
export async function guardPracticeApi(opts?: { requireLogin?: boolean }): Promise<{ response: NextResponse } | { viewer: Viewer; user: SessionUser | null }> {
  const viewer = await getViewer();
  const user = await getCurrentUser();
  const access = getPracticeAccess();
  if (!isViewerAllowed(access, viewer)) {
    return { response: apiError('练习场暂未开放', 403) };
  }
  if ((opts?.requireLogin || access.requireLogin) && !user) {
    return { response: apiError('请先登录', 401) };
  }
  return { viewer, user };
}

export function isActiveUser(user: SessionUser | null): boolean {
  return Boolean(user && user.status === 'active');
}

export function savePracticeAccess(access: PracticeAccess): void {
  const normalized: PracticeAccess = {
    requireLogin: Boolean(access.requireLogin),
    allow: access.allow === 'whitelist' || access.allow === 'all' ? access.allow : 'admins',
    userIds: [...new Set(access.userIds.filter((n) => Number.isInteger(n)))],
  };
  setSetting('practice_access', JSON.stringify(normalized));
  setSetting('practice_require_login', normalized.requireLogin ? '1' : '0');
}

export function getEngineConfigSetting(): Record<string, unknown> | null {
  const raw = getSetting('practice_engine_config');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
