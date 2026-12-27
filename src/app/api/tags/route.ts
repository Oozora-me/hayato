import { NextResponse } from 'next/server';
import { apiError, errorMessage } from '@/lib/server/api';
import { listTags } from '@/lib/server/tags';

export const dynamic = 'force-dynamic';

/** 公开标签目录（供本地牌库等客户端场景使用） */
export async function GET() {
  try {
    return NextResponse.json({ ok: true, tags: listTags() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}
