import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { addOrUpdateSpaceMember, removeSpaceMember } from '@/lib/server/users';

const schema = z.object({
  userId: z.number().int().positive(),
  role: z.enum(['owner', 'editor', 'viewer']),
});

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const spaceId = Number(id);
    if (!Number.isFinite(spaceId) || spaceId <= 0) return apiError('空间不存在', 404);
    const body = schema.parse(await request.json());
    addOrUpdateSpaceMember(spaceId, body.userId, body.role);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const spaceId = Number(id);
    const userId = Number(new URL(request.url).searchParams.get('userId'));
    if (!Number.isFinite(spaceId) || spaceId <= 0) return apiError('空间不存在', 404);
    if (!Number.isFinite(userId) || userId <= 0) return apiError('缺少用户 ID');
    removeSpaceMember(spaceId, userId);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
