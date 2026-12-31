import { NextResponse } from 'next/server';
import { apiError } from '@/lib/server/api';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { guardPracticeApi, isActiveUser } from '@/lib/server/practice/access';
import { saveSessionAsBoard } from '@/lib/server/practice/sessions';
import { practiceApiError } from '@/lib/server/practice/http';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await guardPracticeApi({ requireLogin: true });
  if ('response' in gate) return gate.response;
  if (!gate.user) return apiError('请先登录', 401);
  if (!isActiveUser(gate.user)) return NextResponse.json({ error: '账号待审核，暂不能保存为牌局', code: 'PENDING_READONLY' }, { status: 403 });
  if (hitRateLimit(`practice:save-board:${gate.user.id}:${clientIp(request)}`, 30, 60_000)) {
    return apiError('操作过于频繁，请稍后再试', 429);
  }
  const { id } = await ctx.params;
  const sid = Number(id);
  if (!Number.isInteger(sid) || sid <= 0) return NextResponse.json({ error: '记录不存在', code: 'NOT_FOUND' }, { status: 404 });
  try {
    return NextResponse.json(saveSessionAsBoard(gate.user.id, sid));
  } catch (error) {
    return practiceApiError(error);
  }
}
