import { NextResponse } from 'next/server';
import { isAdmin } from './auth';

/** API 路由守卫：非管理员返回 401 响应 */
export async function requireAdminApi(): Promise<NextResponse | null> {
  if (await isAdmin()) return null;
  return NextResponse.json({ error: '未登录或会话已过期，请重新登录管理后台' }, { status: 401 });
}

export function apiError(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
