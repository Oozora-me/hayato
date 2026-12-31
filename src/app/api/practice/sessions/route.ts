import { NextResponse } from 'next/server';
import { apiError } from '@/lib/server/api';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { guardPracticeApi } from '@/lib/server/practice/access';
import { createSessionRecord, listSessionSummaries } from '@/lib/server/practice/sessions';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') ?? '20');
  const cursor = url.searchParams.get('cursor');
  try {
    return NextResponse.json(listSessionSummaries(gate.user.id, { limit: Number.isFinite(limit) ? limit : 20, cursor }));
  } catch (error) {
    return practiceApiError(error);
  }
}

export async function POST(request: Request) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (hitRateLimit(`practice:session:create:${gate.user.id}:${clientIp(request)}`, 60, 60_000)) {
    return apiError('操作过于频繁，请稍后再试', 429);
  }
  try {
    const body = await request.json();
    const result = createSessionRecord(gate.user.id, body);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    return practiceApiError(error);
  }
}
