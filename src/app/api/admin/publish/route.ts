import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { createCollection, deleteCollection, importPbn } from '@/lib/server/importer';

const schema = z.object({
  title: z.string().trim().min(1, '牌集标题不能为空').max(120),
  note: z.string().max(600).optional(),
  files: z
    .array(z.object({ name: z.string().min(1).max(300), content: z.string().min(1) }))
    .min(1, '没有可上传的牌谱内容')
    .max(60, '单次最多上传 60 个文件'),
});

function randomSlug(): string {
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * 把本地牌库里的牌集发布到云端：新建一个公开牌集（slug 以 local- 开头），
 * 并把上传的 PBN 内容作为一个轮次导入。仅管理员可用。
 */
export async function POST(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = schema.parse(await request.json());
    const totalSize = body.files.reduce((sum, f) => sum + f.content.length, 0);
    if (totalSize > 20 * 1024 * 1024) return apiError('上传内容过大（上限 20MB），请分批上传');

    const note = body.note?.trim() || '';
    const slug = randomSlug();
    const collectionId = createCollection({
      title: body.title,
      slug,
      subtitle: note || '由本地牌库上传',
      description: note,
      kind: 'set',
      category: '个人牌集',
      accent: 'emerald',
      isPublic: true,
    });

    try {
      const result = importPbn({
        collectionId,
        stageTitle: '本地牌库',
        roundTitle: body.title,
        oneRoundPerFile: false,
        files: body.files,
      });
      if (result.boardsInserted === 0) {
        deleteCollection(collectionId);
        return apiError(result.errors[0] ?? '没有解析到任何牌局');
      }
      revalidatePath('/', 'layout');
      return NextResponse.json({
        ok: true,
        collectionId,
        slug,
        boardsInserted: result.boardsInserted,
        roundIds: result.roundIds,
        warnings: result.errors.slice(0, 5),
      });
    } catch (error) {
      deleteCollection(collectionId);
      throw error;
    }
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
