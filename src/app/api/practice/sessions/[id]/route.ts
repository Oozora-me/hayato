import { NextResponse } from 'next/server';
import { apiError } from '@/lib/server/api';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { guardPracticeApi } from '@/lib/server/practice/access';
import { deleteSessionRecord, getSessionRecord, patchSessionRecord } from '@/lib/server/practice/sessions';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

function parseId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  const { id } = await ctx.params;
  const sid = parseId(id);
  if (sid === null) return apiError('记录不存在', 404);
  const record = getSessionRecord(gate.user.id, sid);
  if (!record) return NextResponse.json({ error: '记录不存在', code: 'NOT_FOUND' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (hitRateLimit(`practice:session:patch:${gate.user.id}:${clientIp(request)}`, 120, 60_000)) {
    return apiError('操作过于频繁，请稍后再试', 429);
  }
  const { id } = await ctx.params;
  const sid = parseId(id);
  if (sid === null) return NextResponse.json({ error: '记录不存在', code: 'NOT_FOUND' }, { status: 404 });
  try {
    const body = await request.json();
    return NextResponse.json(patchSessionRecord(gate.user.id, sid, body));
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    return practiceApiError(error);
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  const { id } = await ctx.params;
  const sid = parseId(id);
  if (sid === null) return NextResponse.json({ error: '记录不存在', code: 'NOT_FOUND' }, { status: 404 });
  try {
    deleteSessionRecord(gate.user.id, sid);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return practiceApiError(error);
  }
}
