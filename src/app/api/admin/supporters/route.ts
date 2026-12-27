import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { createSupporter, deleteSupporter, listAdminSupporters, updateSupporter } from '@/lib/server/supporters';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  displayName: z.string().trim().min(1, '显示名称不能为空').max(30),
  avatarUrl: z.string().max(500).optional(),
  message: z.string().max(120).optional(),
  badge: z.string().max(20).optional(),
  amountLabel: z.string().max(20).optional(),
  isVisible: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const updateSchema = createSchema.partial().extend({ id: z.number().int().positive() });

function refreshHome() {
  try {
    revalidatePath('/');
    revalidatePath('/', 'layout');
  } catch {
    /* ignore */
  }
}

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, supporters: listAdminSupporters() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const input = createSchema.parse(await request.json());
    const supporter = createSupporter(input);
    refreshHome();
    return NextResponse.json({ ok: true, supporter });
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
    const supporter = updateSupporter(id, patch);
    refreshHome();
    return NextResponse.json({ ok: true, supporter });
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
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少赞赏者 ID');
    deleteSupporter(id);
    refreshHome();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
