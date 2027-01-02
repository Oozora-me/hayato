import { NextResponse } from 'next/server';
import { apiError } from '@/lib/server/api';
import { getViewer } from '@/lib/server/auth';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { guardPracticeApi, isActiveUser } from '@/lib/server/practice/access';
import { PracticeSystemError, deleteSystem, findSystemByKey, getSystemDetail, updateSystem } from '@/lib/server/practice/systems';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const viewer = await getViewer();
  const detail = getSystemDetail(slug, viewer);
  if (!detail) return NextResponse.json({ error: '体系不存在', code: 'NOT_FOUND' }, { status: 404 });
  return NextResponse.json(detail);
}

function numericId(key: string): number {
  const n = Number(key);
  if (!Number.isInteger(n) || n <= 0) throw new PracticeSystemError('VALIDATION_FAILED', '此接口需要数值型体系 id', 400);
  return n;
}

export async function PATCH(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (!isActiveUser(gate.user)) return NextResponse.json({ error: '账号待审核，暂不能修改体系', code: 'PENDING_READONLY' }, { status: 403 });
  if (hitRateLimit(`practice:system:patch:${gate.user.id}:${clientIp(request)}`, 30, 60_000)) return apiError('操作过于频繁，请稍后再试', 429);
  const { slug } = await ctx.params;
  try {
    const id = numericId(slug);
    const text = await request.text();
    // 体系定义 JSON 随规则增长已超过 256KB（v26 约 805KB），放宽到 4MB 避免正常保存/切换约定被 413
    if (text.length > 4 * 1024 * 1024) return NextResponse.json({ error: '请求体过大', code: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
    const body = JSON.parse(text) as Parameters<typeof updateSystem>[2];
    const patch: Parameters<typeof updateSystem>[2] = { expectedVersion: body.expectedVersion };
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length === 0 || body.name.trim().length > 60) throw new PracticeSystemError('VALIDATION_FAILED', 'name 需为 1-60 字符', 400);
      patch.name = body.name.trim();
    }
    if (body.description !== undefined) {
      if (typeof body.description !== 'string' || body.description.length > 500) throw new PracticeSystemError('VALIDATION_FAILED', 'description 过长', 400);
      patch.description = body.description;
    }
    if (body.definition !== undefined) patch.definition = body.definition;
    if (body.isPublic !== undefined) patch.isPublic = Boolean(body.isPublic);
    return NextResponse.json(updateSystem(id, gate.viewer, patch));
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    return practiceApiError(error);
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (!isActiveUser(gate.user)) return NextResponse.json({ error: '账号待审核，暂不能删除体系', code: 'PENDING_READONLY' }, { status: 403 });
  const { slug } = await ctx.params;
  try {
    const id = numericId(slug);
    const row = findSystemByKey(String(id));
    if (!row) return NextResponse.json({ error: '体系不存在', code: 'NOT_FOUND' }, { status: 404 });
    deleteSystem(id, gate.viewer);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return practiceApiError(error);
  }
}
