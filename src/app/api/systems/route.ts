import { NextResponse } from 'next/server';
import { apiError } from '@/lib/server/api';
import { getViewer } from '@/lib/server/auth';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { guardPracticeApi, isActiveUser } from '@/lib/server/practice/access';
import { PracticeSystemError, createSystemFromBase, listSystems } from '@/lib/server/practice/systems';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scope = url.searchParams.get('scope') === 'mine' ? 'mine' : 'public';
  if (scope === 'mine') {
    const gate = await guardPracticeApi({ requireLogin: true });
    if ('response' in gate) return gate.response;
    if (!gate.user) return apiError('请先登录', 401);
    return NextResponse.json(listSystems(gate.viewer, 'mine'));
  }
  const viewer = await getViewer();
  return NextResponse.json(listSystems(viewer, 'public'));
}

export async function POST(request: Request) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (!isActiveUser(gate.user)) return NextResponse.json({ error: '账号待审核，暂不能创建体系', code: 'PENDING_READONLY' }, { status: 403 });
  if (hitRateLimit(`practice:system:create:${gate.user.id}:${clientIp(request)}`, 30, 60_000)) return apiError('操作过于频繁，请稍后再试', 429);
  try {
    const body = (await request.json()) as { baseSystemId?: number | string; name?: string };
    if (typeof body.name !== 'string' || body.name.trim().length === 0 || body.name.trim().length > 60) {
      throw new PracticeSystemError('VALIDATION_FAILED', '名称需为 1-60 个字符', 400);
    }
    const baseKey = body.baseSystemId !== undefined ? String(body.baseSystemId) : '';
    if (!baseKey) throw new PracticeSystemError('VALIDATION_FAILED', '缺少来源体系 baseSystemId', 400);
    const created = createSystemFromBase(gate.user.id, baseKey, body.name.trim(), gate.viewer);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) return apiError('请求体不是合法 JSON', 400);
    return practiceApiError(error);
  }
}
