import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { getCurrentUser, isAdmin } from '@/lib/server/auth';
import { getDb, nowIso } from '@/lib/server/db';
import { getCollectionById } from '@/lib/server/queries';

const schema = z.object({
  title: z.string().trim().min(1, '牌集标题不能为空').max(60, '牌集标题最多 60 个字符').optional(),
  isPublic: z.boolean().optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return apiError('请先登录', 401);
  if (user.status !== 'active') return apiError('账号待审核：审核通过后才能管理个人牌集', 403);
  try {
    const { id } = await ctx.params;
    const collectionId = Number(id);
    if (!Number.isFinite(collectionId) || collectionId <= 0) return apiError('牌集不存在', 404);
    const collection = getCollectionById(collectionId);
    if (!collection || !collection.isPersonal) return apiError('个人牌集不存在', 404);
    const admin = await isAdmin();
    if (!admin && collection.ownerUserId !== user.id) return apiError('无权管理该牌集', 403);
    const body = schema.parse(await request.json());
    if (body.title === undefined && body.isPublic === undefined) return apiError('没有需要修改的内容');
    const title = body.title ?? collection.title;
    const isPublic = body.isPublic === undefined ? collection.isPublic : body.isPublic;
    getDb()
      .prepare('UPDATE collections SET title = ?, is_public = ?, updated_at = ? WHERE id = ?')
      .run(title, isPublic ? 1 : 0, nowIso(), collectionId);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, collection: getCollectionById(collectionId) });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
