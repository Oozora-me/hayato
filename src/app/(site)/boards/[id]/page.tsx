import { notFound, redirect } from 'next/navigation';
import { BoardWorkbench } from '@/components/board/board-workbench';
import { displayStageTitle, type WorkbenchContext, type WorkbenchGroup, type WorkbenchVariant } from '@/components/board/types';
import type { BoardSummary } from '@/lib/server/boards';
import { getCurrentUser, getViewer } from '@/lib/server/auth';
import { canEditCollection } from '@/lib/server/access';
import { ensureSeeded } from '@/lib/server/importer';
import { findBoardIdInTable, getBoardPageData, getBoardPbnMap } from '@/lib/server/queries';
import { getBoardTags, listTags } from '@/lib/server/tags';

export const dynamic = 'force-dynamic';

interface BoardPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ table?: string; edit?: string; present?: string }>;
}

function toVariant(v: BoardSummary, pbn: string): WorkbenchVariant {
  return {
    id: String(v.id),
    pbn,
    boardNo: v.boardNo,
    room: v.room,
    tableNo: v.tableNo,
    contract: v.contract,
    declarer: v.declarer,
    result: v.result,
    nsScore: v.nsScore,
    scoring: v.scoring,
    dealer: v.dealer,
    vulnerable: v.vulnerable,
    nsNames: v.nsNames,
    ewNames: v.ewNames,
    hasPlay: v.hasPlay,
  };
}

export async function generateMetadata({ params }: BoardPageProps) {
  const { id } = await params;
  const boardId = Number(id);
  if (!Number.isFinite(boardId) || boardId <= 0) return { title: '牌局' };
  ensureSeeded();
  const data = getBoardPageData(boardId);
  if (!data) return { title: '牌局不存在' };
  return {
    title: `${data.collection.title} · 第 ${data.board.boardNo || '?'} 副`,
    description: `查看 ${data.collection.title} 第 ${data.board.boardNo} 副牌的四手牌、叫牌、打牌与双明手分析。`,
  };
}

export default async function BoardPage({ params, searchParams }: BoardPageProps) {
  const { id } = await params;
  const sp = await searchParams;
  const boardId = Number(id);
  if (!Number.isFinite(boardId) || boardId <= 0) notFound();

  ensureSeeded();
  const viewer = await getViewer();
  const data = getBoardPageData(boardId, { viewer });
  if (!data) notFound();

  // 打标权限：需对所属牌集有编辑权限（个人牌集本人 / 空间 owner、editor / 管理员）
  const currentUser = await getCurrentUser();
  const canEditTags = Boolean(
    currentUser &&
      canEditCollection(data.collection, { userId: currentUser.id, isAdmin: currentUser.role === 'admin' }),
  );
  const tagOptions = listTags().map((t) => ({ slug: t.slug, name: t.name, category: t.category, description: t.description }));
  const boardTags = getBoardTags(data.board.id).map((t) => t.slug);

  // 牌桌切换：?table= 指向另一张牌桌时，跳到同一轮次同牌号在该桌的牌局
  const targetTable = sp.table?.trim();
  if (targetTable && data.round && targetTable !== data.tableNo) {
    const targetId = findBoardIdInTable(data.round.id, data.board.boardNo, targetTable);
    if (targetId && targetId !== boardId) {
      redirect(`/boards/${targetId}?table=${encodeURIComponent(targetTable)}`);
    }
  }

  const allSummaries: BoardSummary[] = data.groups.flatMap((g) => g.variants);
  const ids = allSummaries.map((v) => v.id);
  if (!ids.includes(data.board.id)) ids.push(data.board.id);
  const pbnMap = getBoardPbnMap(ids);

  const groups: WorkbenchGroup[] = data.groups.map((g) => ({
    boardNo: g.boardNo,
    variants: g.variants.map((v) => toVariant(v, pbnMap.get(v.id) ?? '')),
  }));

  const currentId = String(data.board.id);
  let currentVariant = groups.flatMap((g) => g.variants).find((v) => v.id === currentId) ?? null;
  if (!currentVariant) {
    currentVariant = toVariant(data.board, pbnMap.get(data.board.id) ?? data.board.pbn);
    groups.push({ boardNo: data.board.boardNo, variants: [currentVariant] });
  }
  if (!currentVariant.pbn) currentVariant = { ...currentVariant, pbn: data.board.pbn };

  // 切桌目标：同一轮次、同一牌号在各张牌桌的 board id（客户端切桌时直接跳到目标 id，不再走服务端 redirect 造成闪屏）
  const tableTargets: Record<string, string> = {};
  if (data.round) {
    for (const t of data.tableOptions) {
      const tid = findBoardIdInTable(data.round.id, data.board.boardNo, t);
      if (tid) tableTargets[t] = String(tid);
    }
  }

  const tableQuery = data.tableNo ? `?table=${encodeURIComponent(data.tableNo)}` : '';
  const backHref = data.round ? `/rounds/${data.round.id}${tableQuery}` : `/events/${data.collection.slug}`;

  const context: WorkbenchContext = {
    mode: 'server',
    collectionTitle: data.collection.title,
    collectionSubtitle: data.collection.subtitle,
    collectionSlug: data.collection.slug,
    roundTitle: data.round?.title,
    roundSubtitle: data.round?.subtitle,
    stageTitle: displayStageTitle(data.stageTitle, data.round?.title) || undefined,
    tableNo: data.tableNo || undefined,
    roundId: data.round?.id ?? null,
    collectionId: data.collection.id,
    backHref,
    backLabel: data.round ? '返回轮次' : '返回赛事',
    tableOptions: data.tableOptions,
    tableTargets,
  };

  return (
    <BoardWorkbench
      context={context}
      board={currentVariant}
      groups={groups}
      // 编辑只在本页生成「本地演示」草稿（不写库，可导出 PBN），移动端/访客也可用
      canEdit
      initialEditing={sp.edit === '1'}
      initialPresenting={sp.present === '1' && sp.edit !== '1'}
      initialBoardTags={boardTags}
      tagOptions={tagOptions}
      canEditTags={canEditTags}
    />
  );
}
