import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { getCurrentUser, USER_SESSION_COOKIE } from '@/lib/server/auth';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';
import { changeUserPassword, updateDisplayName, getUserById } from '@/lib/server/users';

const schema = z
  .object({
    displayName: z.string().trim().min(1, '显示名称不能为空').max(30, '显示名称最多 30 个字符').optional(),
    currentPassword: z.string().max(200).optional(),
    newPassword: z.string().min(8, '新密码至少 8 位').max(72, '新密码请控制在 72 位以内').optional(),
  })
  .refine((v) => !v.newPassword || Boolean(v.currentPassword), { message: '修改密码需要填写当前密码', path: ['currentPassword'] });

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return apiError('请先登录', 401);
  if (user.status !== 'active') return apiError('账号待审核：审核通过后才能修改资料或密码', 403);
  try {
    const body = schema.parse(await request.json());
    let updated = user;
    if (body.displayName !== undefined) updated = updateDisplayName(user.id, body.displayName);
    if (body.newPassword) {
      if (hitRateLimit(`password:user:${user.id}:${clientIp(request)}`, 10, 30 * 60 * 1000)) {
        return apiError('密码修改过于频繁，请稍后再试', 429);
      }
      const store = await cookies();
      const keepToken = store.get(USER_SESSION_COOKIE)?.value;
      changeUserPassword(user.id, body.currentPassword ?? '', body.newPassword, keepToken);
      updated = getUserById(user.id) ?? updated;
    }
    revalidatePath('/', 'layout');
    return NextResponse.json({
      ok: true,
      user: { id: updated.id, username: updated.username, displayName: updated.displayName, role: updated.role, status: updated.status },
    });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
