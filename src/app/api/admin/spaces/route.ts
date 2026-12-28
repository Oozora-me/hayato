import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { createSpace, listAdminSpaces } from '@/lib/server/users';

export const dynamic = 'force-dynamic';

export async function GET() {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, spaces: listAdminSpaces() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(errorMessage(error), 500);
  }
}

const createSchema = z.object({
  title: z.string().trim().min(1, '空间名称不能为空').max(40, '空间名称不能超过 40 个字符'),
  slug: z.string().trim().min(2, 'URL 标识长度需为 2-40 个字符').max(40, 'URL 标识长度需为 2-40 个字符'),
  subtitle: z.string().trim().max(80, '副标题不能超过 80 个字符').optional(),
  description: z.string().trim().max(500, '空间描述不能超过 500 个字符').optional(),
  isPublic: z.boolean().optional(),
  allowRegister: z.boolean().optional(),
  allowMemberUpload: z.boolean().optional(),
});

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = createSchema.parse(await request.json());
    const space = createSpace(body);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, space });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
