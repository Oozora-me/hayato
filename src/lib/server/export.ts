import { getDb } from './db';
import { canViewCollection, normalizeViewer, type Viewer } from './access';
import { getCollectionById, getCollectionBySlug } from './queries';

export interface ExportBoardRow {
  id: number;
  pbn: string;
}

function cleanFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').slice(0, 80) || 'boards';
}

/** HTTP 头只能包含 ASCII；非 ASCII 文件名为空时回退，并附带 RFC 5987 的 filename* */
function pbnResponse(text: string, fileName: string, fallbackName = 'bridgedeck-export') {
  const cleaned = cleanFileName(fileName);
  const ascii = cleaned.replace(/[^\x20-\x7e]/g, '').replace(/^-+|-+$/g, '') || cleanFileName(fallbackName);
  const encoded = encodeURIComponent(`${cleaned}.pbn`);
  return new Response(text, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-pbn; charset=utf-8',
      'Content-Disposition': `attachment; filename="${ascii}.pbn"; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'no-store',
    },
  });
}

export function exportResponse(searchParams: URLSearchParams, viewer?: Viewer | null): Response {
  const db = getDb();
  const v = normalizeViewer(viewer);

  const boardId = Number(searchParams.get('board'));
  if (Number.isFinite(boardId) && boardId > 0) {
    const row = db.prepare('SELECT id, pbn, board_no, collection_id FROM boards WHERE id = ?').get(boardId) as
      | { id: number; pbn: string; board_no: number; collection_id: number }
      | undefined;
    const collection = row ? getCollectionById(row.collection_id) : null;
    if (!row || !collection || !canViewCollection(collection, v)) return Response.json({ error: '牌局不存在' }, { status: 404 });
    return pbnResponse(row.pbn.endsWith('\n') ? row.pbn : `${row.pbn}\n`, `board-${row.board_no || row.id}`);
  }

  const roundId = Number(searchParams.get('round'));
  if (Number.isFinite(roundId) && roundId > 0) {
    const round = db.prepare('SELECT id, title, collection_id FROM rounds WHERE id = ?').get(roundId) as
      | { id: number; title: string; collection_id: number }
      | undefined;
    const collection = round ? getCollectionById(round.collection_id) : null;
    if (!round || !collection || !canViewCollection(collection, v)) return Response.json({ error: '轮次不存在' }, { status: 404 });
    const rows = db.prepare('SELECT id, pbn FROM boards WHERE round_id = ? ORDER BY board_no, id').all(roundId) as unknown as ExportBoardRow[];
    return pbnResponse(rows.map((r) => r.pbn.trimEnd()).join('\n\n') + '\n', round.title, `round-${round.id}`);
  }

  const slug = searchParams.get('collection');
  if (slug) {
    const collection = getCollectionBySlug(slug);
    if (!collection || !canViewCollection(collection, v)) return Response.json({ error: '牌集不存在' }, { status: 404 });
    const rows = db
      .prepare(`
        SELECT b.id, b.pbn FROM boards b
        LEFT JOIN rounds r ON r.id = b.round_id
        LEFT JOIN stages s ON s.id = r.stage_id
        WHERE b.collection_id = ?
        ORDER BY s.sort_order, r.sort_order, b.board_no, b.id
      `)
      .all(collection.id) as unknown as ExportBoardRow[];
    return pbnResponse(rows.map((r) => r.pbn.trimEnd()).join('\n\n') + '\n', collection.title, slug);
  }

  return Response.json({ error: '需要提供 board、round 或 collection 参数' }, { status: 400 });
}
