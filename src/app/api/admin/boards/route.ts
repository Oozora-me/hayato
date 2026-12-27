import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { getDb, nowIso } from '@/lib/server/db';
import { apiError, errorMessage, requireAdminApi } from '@/lib/server/api';
import { adminListBoards, getRoundDetail } from '@/lib/server/queries';
import { getBoardTagsMap } from '@/lib/server/tags';
import { extractBoardMeta } from '@/lib/server/boards';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';

export async function GET(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  const { searchParams } = new URL(request.url);
  const collectionId = Number(searchParams.get('collectionId')) || undefined;
  const roundId = Number(searchParams.get('roundId')) || undefined;
  const q = searchParams.get('q') ?? undefined;
  const tagSlug = searchParams.get('tag') ?? undefined;
  const limit = Number(searchParams.get('limit')) || 60;
  const offset = Number(searchParams.get('offset')) || 0;
  const { rows, total } = adminListBoards({ collectionId, roundId, query: q, tagSlug, limit, offset });

  // 附带每行的轮次/牌集名称与牌例标签，方便后台展示
  const db = getDb();
  const roundNames = new Map<number, string>();
  for (const row of rows) {
    if (row.roundId && !roundNames.has(row.roundId)) {
      const r = db.prepare('SELECT title FROM rounds WHERE id = ?').get(row.roundId) as { title: string } | undefined;
      roundNames.set(row.roundId, r?.title ?? '');
    }
  }
  const tagsByBoard = getBoardTagsMap(rows.map((r) => r.id));
  return NextResponse.json({
    ok: true,
    total,
    rows: rows.map((r) => ({
      ...r,
      roundTitle: r.roundId ? roundNames.get(r.roundId) ?? '' : '',
      tags: (tagsByBoard.get(r.id) ?? []).map((t) => ({ slug: t.slug, name: t.name, category: t.category })),
    })),
  });
}

/** 更新单副牌（保存编辑后的 PBN） */
export async function PUT(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const body = (await request.json()) as { id?: unknown; pbn?: unknown };
    const id = Number(body.id);
    const pbn = typeof body.pbn === 'string' ? body.pbn : '';
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少牌局 ID');
    if (!pbn.trim()) return apiError('PBN 内容为空');
    const parsed = parsePbn(pbn);
    if (parsed.boards.length !== 1) return apiError('保存内容必须恰好包含一副牌');
    const board = parsed.boards[0]!;
    const meta = extractBoardMeta(board);
    const canonical = serializeBoard(board);
    const db = getDb();
    const existing = db.prepare('SELECT id, round_id, collection_id FROM boards WHERE id = ?').get(id) as { id: number; round_id: number | null; collection_id: number } | undefined;
    if (!existing) return apiError('牌局不存在', 404);
    db.prepare(`
      UPDATE boards SET board_no = ?, room = ?, table_no = ?, contract = ?, declarer = ?, result = ?, ns_score = ?, scoring = ?, dealer = ?, vulnerable = ?, ns_names = ?, ew_names = ?, has_play = ?, pbn = ?, tags_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      meta.boardNo, meta.room, meta.tableNo, meta.contract, meta.declarer, meta.result, meta.nsScore, meta.scoring,
      meta.dealer, meta.vulnerable, meta.nsNames, meta.ewNames, meta.hasPlay, canonical, meta.tagsJson, nowIso(), id,
    );
    // 返回最新的同轮分组，便于客户端刷新导航
    let groups: import('@/lib/server/boards').BoardGroup[] = [];
    if (existing.round_id) {
      const detail = getRoundDetail(existing.round_id, { includePrivate: true });
      groups = detail?.groups ?? [];
    }
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true, pbn: canonical, board: { ...meta, id }, groups });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}

export async function DELETE(request: Request) {
  const denied = await requireAdminApi();
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) return apiError('缺少牌局 ID');
    getDb().prepare('DELETE FROM boards WHERE id = ?').run(id);
    revalidatePath('/', 'layout');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(errorMessage(error));
  }
}
