import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { getCurrentUser } from '@/lib/server/auth';
import { canEditCollection } from '@/lib/server/access';
import { getDb } from '@/lib/server/db';
import { getCollectionById } from '@/lib/server/queries';
import { getBoardTags, listTags, setBoardTags } from '@/lib/server/tags';

export const dynamic = 'force-dynamic';

const schema = z.object({
  tags: z.array(z.string().trim().min(1).max(64)).max(30, '标签数量过多'),
});

interface BoardRow {
  id: number;
  collection_id: number;
}

function findBoard(boardId: number): BoardRow | null {
  const row = getDb().prepare('SELECT id, collection_id FROM boards WHERE id = ?').get(boardId) as BoardRow | undefined;
  return row ?? null;
}

/** 某副牌的标签与全部可选标签 */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const boardId = Number(id);
    if (!Number.isFinite(boardId) || boardId <= 0) return apiError('牌局不存在', 404);
    if (!findBoard(boardId)) return apiError('牌局不存在', 404);
    return NextResponse.json(
      { ok: true, tags: getBoardTags(boardId), available: listTags() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

/** 覆盖保存某副牌的手动标签（需对所属牌集有编辑权限） */
export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) return apiError('请先登录后再打标', 401);
    const { id } = await ctx.params;
    const boardId = Number(id);
    if (!Number.isFinite(boardId) || boardId <= 0) return apiError('牌局不存在', 404);
    const board = findBoard(boardId);
    if (!board) return apiError('牌局不存在', 404);
    const collection = getCollectionById(board.collection_id);
    if (!collection) return apiError('牌集不存在', 404);
    const viewer = { userId: user.id, isAdmin: user.role === 'admin' };
    if (!canEditCollection(collection, viewer)) {
      return apiError('没有编辑该牌集的权限，无法给这副牌打标', 403);
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError('请求格式不正确');
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? '参数不正确');
    const tags = setBoardTags(boardId, parsed.data.tags, user.id, 'manual');
    revalidatePath(`/boards/${boardId}`);
    return NextResponse.json({ ok: true, tags, available: listTags() });
  } catch (error) {
    if (error instanceof Error && error.message.includes('不存在')) return apiError(error.message, 400);
    return apiError(errorMessage(error), 500);
  }
}
