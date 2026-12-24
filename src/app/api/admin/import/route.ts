import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { importPbn } from '@/lib/server/importer';

const schema = z.object({
  collectionId: z.number().int().positive(),
  stageId: z.number().int().positive().nullable().optional(),
  stageTitle: z.string().max(120).optional(),
  roundId: z.number().int().positive().nullable().optional(),
  roundTitle: z.string().max(120).optional(),
  oneRoundPerFile: z.boolean().optional(),
  files: z
    .array(z.object({ name: z.string().min(1).max(300), content: z.string().min(1) }))
    .min(1, '请至少提供一个 PBN 文件')
    .max(200, '单次最多导入 200 个文件'),
});

export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = await request.json();
    const input = schema.parse(body);
    const totalSize = input.files.reduce((sum, f) => sum + f.content.length, 0);
    if (totalSize > 40 * 1024 * 1024) return apiError('单次导入内容过大（上限约 40MB），请分批导入');
    const result = importPbn(input);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
