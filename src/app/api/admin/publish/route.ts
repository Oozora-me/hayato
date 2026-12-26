import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, errorMessage } from '@/lib/server/api';
import { getCurrentUser, getViewer } from '@/lib/server/auth';
import { hasSpaceRole, isSpaceMember } from '@/lib/server/access';
import { getDb } from '@/lib/server/db';
import { importPbn } from '@/lib/server/importer';
import { getCollectionById, getCollectionBySlug, listUploadableCollections } from '@/lib/server/queries';
import { clientIp, hitRateLimit } from '@/lib/server/rate-limit';

const schema = z.object({
  collectionSlug: z.string().trim().min(1, '缺少目标牌集').max(100),
  title: z.string().trim().min(1, '牌集标题不能为空').max(120),
  note: z.string().max(600).optional(),
  files: z
    .array(z.object({ name: z.string().min(1).max(300), content: z.string().min(1) }))
    .min(1, '没有可上传的牌谱内容')
    .max(60, '单次最多上传 60 个文件'),
});

/**
 * 把本地牌库里的牌集上传到云端指定牌集（空间「允许上传」为总开关，关闭时该空间内任何牌集都不能上传）：
 * - 普通登录用户：只能上传到自己的个人牌集（需所属空间允许上传）；
 * - 空间 owner/editor：可上传到所在空间内有编辑权限、且公开并开启 allow_upload 的非个人牌集；
 * - 站点管理员：可上传到允许上传空间内公开且开启 allow_upload 的非个人牌集，或自己的个人牌集。
 * 每次上传在目标牌集下新建一个轮次归档，不再新建牌集。
 */
export async function POST(request: Request) {
  try {
    const viewer = await getViewer();
    const currentUser = await getCurrentUser();
    if (!viewer.isAdmin && viewer.userId === null) {
      return apiError('请先登录后再上传到云端牌集', 401);
    }
    if (currentUser && currentUser.status !== 'active') {
      return apiError('账号待审核：审核通过后才能上传牌局', 403);
    }
    const body = schema.parse(await request.json());
    const totalSize = body.files.reduce((sum, f) => sum + f.content.length, 0);
    if (totalSize > 20 * 1024 * 1024) return apiError('上传内容过大（上限 20MB），请分批上传');

    const target = getCollectionBySlug(body.collectionSlug);
    if (!target) return apiError('目标牌集不存在');

    const spaceRow = target.spaceId
      ? (getDb().prepare('SELECT allow_member_upload FROM spaces WHERE id = ?').get(target.spaceId) as
          | { allow_member_upload: number }
          | undefined)
      : undefined;
    const spaceAllowsUpload = Boolean(spaceRow?.allow_member_upload);

    if (target.isPersonal && target.ownerUserId === viewer.userId) {
      if (!spaceAllowsUpload) return apiError('当前空间已关闭上传，请联系管理员', 403);
      if (viewer.userId !== null && !isSpaceMember(target.spaceId, viewer.userId) && !viewer.isAdmin) {
        return apiError('你已不是该空间成员，无法上传', 403);
      }
    } else if (!target.isPersonal && viewer.isAdmin) {
      if (!spaceAllowsUpload) {
        return apiError('该空间已关闭上传，如需上传请先在「空间管理」开启该空间的允许上传开关', 403);
      }
      if (!target.allowUpload || !target.isPublic) {
        const allowed = listUploadableCollections();
        return apiError(
          allowed.length > 0
            ? `牌集「${target.title}」未开启上传权限，请选择：${allowed.map((c) => c.title).join('、')}`
            : '没有开启上传权限的牌集，请先在「空间管理」开启空间上传，并在牌集上开启「允许本地牌库上传」',
          403,
        );
      }
    } else if (!target.isPersonal && hasSpaceRole(target.spaceId, viewer, 'editor')) {
      if (!spaceAllowsUpload) return apiError('该空间已关闭上传，无法向空间内牌集上传', 403);
      if (!target.allowUpload || !target.isPublic) {
        return apiError('该牌集未开启本地牌库上传（需在管理后台勾选「允许本地牌库上传到此牌集」并设为公开）', 403);
      }
    } else {
      return apiError(target.isPersonal ? '只能上传到自己的个人牌集' : '无权上传到该牌集', 403);
    }

    if (hitRateLimit(`upload:user:${viewer.userId ?? 'admin'}:${clientIp(request)}`, 30, 10 * 60 * 1000)) {
      return apiError('上传太频繁，请稍后再试', 429);
    }

    const note = body.note?.trim() || '';
    const result = importPbn({
      collectionId: target.id,
      stageTitle: '本地牌库上传',
      roundTitle: body.title,
      oneRoundPerFile: false,
      files: body.files,
    });
    if (result.boardsInserted === 0) {
      return apiError(result.errors[0] ?? '没有解析到任何牌局');
    }
    const roundId = result.roundIds[0] ?? null;
    const fresh = getCollectionById(target.id);
    revalidatePath('/', 'layout');
    return NextResponse.json({
      ok: true,
      collectionId: target.id,
      collectionSlug: target.slug,
      collectionTitle: fresh?.title ?? target.title,
      collectionSpaceTitle: fresh?.spaceTitle ?? '',
      roundId,
      roundHref: roundId ? `/rounds/${roundId}` : `/events/${target.slug}`,
      boardsInserted: result.boardsInserted,
      roundIds: result.roundIds,
      warnings: result.errors.slice(0, 5),
      note,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return apiError(error.issues[0]?.message ?? '参数不正确');
    return apiError(errorMessage(error));
  }
}
