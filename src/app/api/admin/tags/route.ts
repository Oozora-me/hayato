import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { createTag, deleteTag, listAdminTags, updateTag } from '@/lib/server/tags';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  slug: z.string().trim().min(1, '标签标识不能为空').max(48, '标签标识不能超过 48 个字符'),
  name: z.string().trim().min(1, '标签名称不能为空').max(24, '标签名称不能超过 24 个字符'),
  category: z.string().trim().max(20, '标签分类不能超过 20 个字符').optional(),
  description: z.string().trim().max(120, '标签说明不能超过 120 个字符').optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

const updateSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1, '标签名称不能为空').max(24, '标签名称不能超过 24 个字符').optional(),
  category: z.string().trim().max(20, '标签分类不能超过 20 个字符').optional(),
  description: z.string().trim().max(120, '标签说明不能超过 120 个字符').optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, tags: listAdminTags() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const input = createSchema.parse(await request.json());
    const tag = createTag(input);
    return NextResponse.json({ ok: true, tag });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

export async function PATCH(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = updateSchema.parse(await request.json());
    const { id, ...patch } = body;
    const tag = updateTag(id, patch);
    return NextResponse.json({ ok: true, tag });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const id = Number(new URL(request.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) return apiError('缺少标签 ID');
    deleteTag(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
