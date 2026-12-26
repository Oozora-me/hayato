import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getSystemStatus } from '@/lib/server/system-status';

export const dynamic = 'force-dynamic';

/** 当前服务器资源状态（仅管理员） */
export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const status = await getSystemStatus();
    return NextResponse.json({ ok: true, status }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
