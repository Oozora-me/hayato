import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { getCurrentUser } from '@/lib/server/auth';
import { adminUpdateUser, deleteUser } from '@/lib/server/users';

const schema = z.object({
  action: z.enum(['approve', 'enable', 'disable', 'reset_password', 'set_role', 'set_primary_space', 'set_tier', 'set_founder', 'set_phone']),
  password: z.string().optional(),
  role: z.enum(['user', 'admin']).optional(),
  spaceId: z.number().int().positive().optional(),
  tier: z.enum(['normal', 'vip']).optional(),
  founder: z.boolean().optional(),
  phone: z.string().optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const userId = Number(id);
    if (!Number.isFinite(userId) || userId <= 0) return apiError('用户不存在', 404);
    const body = schema.parse(await request.json());
    const user = adminUpdateUser(userId, body.action, {
      password: body.password,
      role: body.role,
      spaceId: body.spaceId,
      tier: body.tier,
      founder: body.founder,
      phone: body.phone,
    });
    revalidatePath('/', 'layout');
    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        tier: user.tier,
        isFounder: user.isFounder,
        phone: user.phone,
      },
    });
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
    const userId = Number(id);
    if (!Number.isFinite(userId) || userId <= 0) return apiError('用户不存在', 404);
    const actor = await getCurrentUser();
    deleteUser(userId, { id: actor?.id ?? null });
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
