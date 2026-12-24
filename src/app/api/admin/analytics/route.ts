import { NextResponse } from 'next/server';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getAnalyticsReport } from '@/lib/server/analytics';

/** 访问统计（仅管理员） */
export async function GET(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const raw = Number(new URL(request.url).searchParams.get('days'));
    const report = getAnalyticsReport(Number.isFinite(raw) && raw > 0 ? raw : 7);
    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
