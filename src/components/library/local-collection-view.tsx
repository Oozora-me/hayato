'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { BoardWorkbench } from '@/components/board/board-workbench';
import type { WorkbenchContext, WorkbenchGroup, WorkbenchVariant } from '@/components/board/types';
import {
  getLocalCollection,
  updateLocalBoard,
  type LocalCollection,
} from '@/lib/client/local-store';

interface LocalCollectionViewProps {
  collectionId: string;
  initialEditing?: boolean;
}

const CONTEXT_BASE = {
  mode: 'local' as const,
  collectionSubtitle: '本地牌库 · 仅保存在当前浏览器',
  backHref: '/library',
  backLabel: '返回牌谱工作台',
};

export function LocalCollectionView({ collectionId, initialEditing = false }: LocalCollectionViewProps) {
  const [collection, setCollection] = useState<LocalCollection | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    setError(null);
    getLocalCollection(collectionId)
      .then((row) => {
        if (!alive) return;
        setCollection(row);
        setCurrentId((prev) => (prev && row?.boards.some((b) => b.id === prev) ? prev : row?.boards[0]?.id ?? null));
        setLoaded(true);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : '读取本地牌集失败');
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [collectionId]);

  const variants = useMemo<WorkbenchVariant[]>(() => {
    if (!collection) return [];
    return collection.boards.map((b) => ({
      id: b.id,
      pbn: b.pbn,
      boardNo: b.boardNo,
      room: b.room,
      tableNo: b.tableNo,
      contract: b.contract,
      declarer: b.declarer,
      result: b.result,
      nsScore: b.nsScore,
      scoring: b.scoring,
      dealer: b.dealer,
      vulnerable: b.vulnerable,
      nsNames: b.nsNames,
      ewNames: b.ewNames,
      hasPlay: b.hasPlay,
    }));
  }, [collection]);

  // 本地牌集按记录顺序逐副排列（不需要开/闭室版本切换）
  const groups = useMemo<WorkbenchGroup[]>(
    () => variants.map((v) => ({ boardNo: v.boardNo, variants: [v] })),
    [variants],
  );

  const currentVariant = variants.find((v) => v.id === currentId) ?? variants[0] ?? null;

  const context = useMemo<WorkbenchContext>(
    () => ({
      ...CONTEXT_BASE,
      collectionTitle: collection?.title || '本地牌集',
    }),
    [collection?.title],
  );

  const handleNavigate = useCallback((v: WorkbenchVariant) => {
    setCurrentId(v.id);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handlePersist = useCallback(
    async (variantId: string, pbn: string) => {
      const updated = await updateLocalBoard(collectionId, variantId, pbn);
      if (!updated) throw new Error('本地牌集不存在，可能已被删除');
      setCollection(updated);
    },
    [collectionId],
  );

  if (!loaded) {
    return (
      <div className="container-page py-8">
        <div className="skeleton h-10 w-56 rounded-xl" />
        <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.92fr)]">
          <div className="skeleton aspect-[1.3/1] w-full rounded-3xl" />
          <div className="skeleton h-[420px] rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container-page py-16">
        <div className="mx-auto max-w-md rounded-2xl border border-danger/30 bg-danger-soft/50 px-5 py-6 text-center">
          <TriangleAlert size={22} className="mx-auto text-danger" />
          <div className="mt-3 text-[15px] font-semibold text-ink">读取本地牌集失败</div>
          <p className="mt-1.5 text-[13px] text-muted">{error}</p>
          <Link href="/library" className="btn btn-sm btn-surface mt-5">
            <ArrowLeft size={14} /> 返回牌谱工作台
          </Link>
        </div>
      </div>
    );
  }

  if (!collection || !currentVariant) {
    return (
      <div className="container-page py-16">
        <div className="mx-auto max-w-md rounded-2xl border border-dashed border-line px-5 py-10 text-center">
          <div className="text-[15px] font-semibold text-ink">找不到这个本地牌集</div>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            它可能已被删除，或者当前浏览器里没有对应的本地数据（本地牌库不会跨设备同步）。
          </p>
          <Link href="/library" className="btn btn-sm btn-primary mt-5">
            <ArrowLeft size={14} /> 返回牌谱工作台
          </Link>
        </div>
      </div>
    );
  }

  return (
    <BoardWorkbench
      context={context}
      board={currentVariant}
      groups={groups}
      canEdit
      initialEditing={initialEditing}
      onNavigate={handleNavigate}
      onPersist={handlePersist}
    />
  );
}
