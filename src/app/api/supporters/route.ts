import { NextResponse } from 'next/server';
import { apiError, errorMessage } from '@/lib/server/api';
import { listVisibleSupporters } from '@/lib/server/supporters';

export const dynamic = 'force-dynamic';

/** 公开的赞赏墙列表（仅后台标记为可见的条目） */
export async function GET() {
  try {
    return NextResponse.json({ ok: true, supporters: listVisibleSupporters() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
