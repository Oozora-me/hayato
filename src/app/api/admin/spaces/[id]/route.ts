import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { deleteSpace, updateSpaceSettings } from '@/lib/server/users';

const schema = z.object({
  isPublic: z.boolean().optional(),
  allowRegister: z.boolean().optional(),
  allowMemberUpload: z.boolean().optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const spaceId = Number(id);
    if (!Number.isFinite(spaceId) || spaceId <= 0) return apiError('空间不存在', 404);
    const body = schema.parse(await request.json());
    const space = updateSpaceSettings(spaceId, body);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, space });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const spaceId = Number(id);
    if (!Number.isFinite(spaceId) || spaceId <= 0) return apiError('空间不存在', 404);
    deleteSpace(spaceId);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
