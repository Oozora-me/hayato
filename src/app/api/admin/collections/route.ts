import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { createCollection, deleteCollection, updateCollection, type NewCollectionInput } from '@/lib/server/importer';
import { getCollectionById } from '@/lib/server/queries';

const createSchema = z.object({
  title: z.string().trim().min(1, '标题不能为空').max(120),
  slug: z.string().trim().max(80).optional(),
  subtitle: z.string().max(200).optional(),
  description: z.string().max(4000).optional(),
  kind: z.enum(['event', 'set', 'teaching']).optional(),
  category: z.string().max(30).optional(),
  location: z.string().max(120).optional(),
  startDate: z.string().max(20).optional(),
  endDate: z.string().max(20).optional(),
  sourceUrl: z.string().max(500).optional(),
  accent: z.string().max(20).optional(),
  isPublic: z.boolean().optional(),
  allowUpload: z.boolean().optional(),
  spaceId: z.number().int().positive().nullable().optional(),
});

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = await request.json();
    const input = createSchema.parse(body) as NewCollectionInput;
    const id = createCollection(input);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, id, collection: getCollectionById(id) });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

const patchSchema = createSchema.partial();

export async function PATCH(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = (await request.json()) as { id?: unknown; patch?: unknown };
    const id = Number(body.id);
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少牌集 ID');
    const patch = patchSchema.parse(body.patch ?? {});
    updateCollection(id, patch as Partial<NewCollectionInput>);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, collection: getCollectionById(id) });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少牌集 ID');
    deleteCollection(id);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
