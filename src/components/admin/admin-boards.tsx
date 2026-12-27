'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { formatScore } from '@/lib/core/scoring';
import { SelectField } from '@/components/select-field';
import type { CollectionDetail } from '@/lib/server/queries';

interface AdminBoardRow {
  id: number;
  collectionId: number;
  roundId: number | null;
  boardNo: number;
  room: string;
  tableNo: string;
  contract: string;
  declarer: string;
  result: number | null;
  nsScore: number | null;
  scoring: string;
  dealer: string;
  vulnerable: string;
  nsNames: string;
  ewNames: string;
  hasPlay: boolean;
  roundTitle: string;
  tags?: { slug: string; name: string; category?: string }[];
}

interface AdminTagOption {
  slug: string;
  name: string;
  category: string;
}

interface AdminBoardsProps {
  collections: CollectionDetail[];
  /** 从导入结果跳转过来时预选的牌集 */
  initialCollectionId?: number | null;
}

const PAGE_SIZE = 40;

function roomText(room: string): string {
  const r = room.toLowerCase();
  if (r === 'open') return '开室';
  if (r === 'closed') return '闭室';
  return room || '—';
}

export function AdminBoards({ collections, initialCollectionId }: AdminBoardsProps) {
  const [collectionId, setCollectionId] = useState<number | ''>(initialCollectionId ?? '');
  const [tagSlug, setTagSlug] = useState('');
  const [tagOptions, setTagOptions] = useState<AdminTagOption[]>([]);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<AdminBoardRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/tags', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ok?: boolean; tags?: AdminTagOption[] } | null) => {
        if (alive && json?.ok && Array.isArray(json.tags)) setTagOptions(json.tags);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (initialCollectionId) {
      setCollectionId(initialCollectionId);
      setOffset(0);
    }
  }, [initialCollectionId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebounced(query.trim());
      setOffset(0);
    }, 350);
    return () => window.clearTimeout(t);
  }, [query]);

  const collectionTitle = useCallback(
    (id: number) => collections.find((c) => c.id === id)?.title ?? `牌集 #${id}`,
    [collections],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const p = new URLSearchParams();
    if (collectionId) p.set('collectionId', String(collectionId));
    if (tagSlug) p.set('tag', tagSlug);
    if (debounced) p.set('q', debounced);
    p.set('limit', String(PAGE_SIZE));
    p.set('offset', String(offset));
    fetch(`/api/admin/boards?${p.toString()}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean; rows?: AdminBoardRow[]; total?: number; error?: string };
        if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
        return json;
      })
      .then((json) => {
        if (!alive) return;
        setRows(json.rows ?? []);
        setTotal(json.total ?? 0);
        setError(null);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : '加载失败');
        setRows([]);
        setTotal(0);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [collectionId, tagSlug, debounced, offset, reloadKey]);

  const removeBoard = async (row: AdminBoardRow) => {
    if (pendingDelete !== null) return;
    if (!window.confirm(`确定删除「${collectionTitle(row.collectionId)} · 第 ${row.boardNo} 副（${roomText(row.room)}）」吗？该操作不可恢复。`)) return;
    setPendingDelete(row.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/boards?id=${row.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setPendingDelete(null);
    }
  };

  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(total, offset + PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageNo = Math.floor(offset / PAGE_SIZE) + 1;
  const goPage = (delta: number) => {
    if (loading) return;
    setOffset(Math.min(Math.max(0, offset + delta * PAGE_SIZE), Math.max(0, (totalPages - 1) * PAGE_SIZE)));
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3.5">
        <SelectField
          value={collectionId === '' ? '' : String(collectionId)}
          onChange={(e) => {
            setCollectionId(e.target.value === '' ? '' : Number(e.target.value));
            setOffset(0);
          }}
          wrapperClassName="inline-flex w-40 shrink-0 items-center sm:w-44"
          className="h-[38px] w-full truncate rounded-xl border border-line bg-surface pl-3 pr-8 text-[13px] text-ink focus:border-gold focus:outline-none"
          aria-label="按牌集筛选"
          title="按牌集筛选"
        >
          <option value="">全部牌集</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </SelectField>

        <SelectField
          value={tagSlug}
          onChange={(e) => {
            setTagSlug(e.target.value);
            setOffset(0);
          }}
          wrapperClassName="inline-flex w-36 shrink-0 items-center"
          className="h-[38px] w-full truncate rounded-xl border border-line bg-surface pl-3 pr-8 text-[13px] text-ink focus:border-gold focus:outline-none"
          aria-label="按标签筛选"
          title="按牌例标签筛选"
        >
          <option value="">全部标签</option>
          {tagOptions.map((t) => (
            <option key={t.slug} value={t.slug}>
              {t.name}
            </option>
          ))}
        </SelectField>

        <div className="relative min-w-[180px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索定约、牌手或牌号，如 4S、北家姓名、12"
            className="w-full rounded-xl border border-line bg-surface py-2 pl-9 pr-3 text-[13px] text-ink placeholder:text-muted/60 focus:border-gold focus:outline-none"
          />
        </div>

        <button type="button" className="btn btn-sm btn-surface" onClick={() => setReloadKey((k) => k + 1)} title="刷新列表">
          <RefreshCw size={14} className={loading ? 'animate-spin-slow' : ''} /> 刷新
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted tnum">
            共 {total} 条{total > 0 ? ` · 第 ${pageStart}–${pageEnd} 条` : ''}
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={`btn-icon h-8 w-8 border border-line bg-surface ${pageNo <= 1 || loading ? 'cursor-not-allowed opacity-35' : 'hover:border-gold/60 hover:text-gold'}`}
                onClick={() => goPage(-1)}
                aria-disabled={pageNo <= 1 || loading}
                aria-label="上一页"
                title="上一页"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="min-w-[72px] text-center text-[12px] text-ink-2 tnum" title={`共 ${totalPages} 页`}>
                {pageNo} / {totalPages} 页
              </span>
              <button
                type="button"
                className={`btn-icon h-8 w-8 border border-line bg-surface ${pageNo >= totalPages || loading ? 'cursor-not-allowed opacity-35' : 'hover:border-gold/60 hover:text-gold'}`}
                onClick={() => goPage(1)}
                aria-disabled={pageNo >= totalPages || loading}
                aria-label="下一页"
                title="下一页"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
          <TriangleAlert size={15} /> {error}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1020px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="bg-surface-2/70 text-[11.5px] uppercase tracking-[0.08em] text-muted">
                <th className="px-3 py-2.5 font-semibold">牌集 / 轮次</th>
                <th className="px-3 py-2.5 text-center font-semibold">牌号</th>
                <th className="px-3 py-2.5 text-center font-semibold">桌 / 室</th>
                <th className="px-3 py-2.5 font-semibold">定约</th>
                <th className="px-3 py-2.5 font-semibold">标签</th>
                <th className="px-3 py-2.5 text-center font-semibold">结果</th>
                <th className="px-3 py-2.5 text-right font-semibold">NS 分</th>
                <th className="px-3 py-2.5 font-semibold">牌手</th>
                <th className="px-3 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-muted">
                    <LoaderCircle size={18} className="mx-auto animate-spin-slow" />
                    <div className="mt-2 text-[12.5px]">正在加载牌局…</div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[13px] text-muted">
                    没有找到符合条件的牌局。
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-t border-line/70 align-middle hover:bg-surface-2/40">
                    <td className="px-3 py-2.5">
                      <div className="max-w-[190px] truncate text-[12.5px] font-medium text-ink" title={collectionTitle(row.collectionId)}>
                        {collectionTitle(row.collectionId)}
                      </div>
                      <div className="max-w-[190px] truncate text-[11.5px] text-muted" title={row.roundTitle}>
                        {row.roundTitle || '未分轮次'} · #{row.id}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center font-display text-[15px] font-bold text-ink tnum">{row.boardNo || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-[12px] text-ink-2">
                      {row.tableNo ? `${row.tableNo} 桌` : '—'} · {roomText(row.room)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-ink tnum">{row.contract || '—'}</span>
                      {row.declarer && <span className="ml-1.5 text-[11.5px] text-muted">{row.declarer}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.tags && row.tags.length > 0 ? (
                        <div className="flex max-w-[170px] flex-wrap gap-1">
                          {row.tags.map((t) => (
                            <span
                              key={t.slug}
                              className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
                              title={t.category ? `${t.category} · ${t.name}` : t.name}
                              data-admin-board-tag={t.slug}
                            >
                              {t.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center tnum text-ink-2">{row.result !== null ? `${row.result} 墩` : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tnum text-ink">
                      {row.nsScore !== null ? formatScore(row.nsScore) : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="max-w-[170px] truncate text-[12px] text-ink-2" title={`NS ${row.nsNames} / EW ${row.ewNames}`}>
                        NS {row.nsNames || '—'}
                      </div>
                      <div className="max-w-[170px] truncate text-[11.5px] text-muted">EW {row.ewNames || '—'}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <Link href={`/boards/${row.id}`} target="_blank" className="btn-icon h-8 w-8" title="在工作台打开">
                          <ExternalLink size={14} />
                        </Link>
                        <Link href={`/boards/${row.id}?edit=1`} target="_blank" className="btn-icon h-8 w-8" title="编辑这副牌">
                          <Pencil size={14} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => void removeBoard(row)}
                          disabled={pendingDelete === row.id}
                          className="btn-icon h-8 w-8 hover:bg-danger-soft hover:text-danger"
                          title="删除这副牌"
                          aria-label="删除这副牌"
                        >
                          {pendingDelete === row.id ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-surface-2/40 px-4 py-3">
            <button
              type="button"
              className="btn btn-sm btn-surface"
              disabled={offset === 0 || loading}
              onClick={() => goPage(-1)}
            >
              <ChevronLeft size={14} /> 上一页
            </button>
            <span className="text-[12px] text-muted tnum">
              {pageStart}–{pageEnd} / {total} · 第 {pageNo} / {totalPages} 页
            </span>
            <button
              type="button"
              className="btn btn-sm btn-surface"
              disabled={offset + PAGE_SIZE >= total || loading}
              onClick={() => goPage(1)}
            >
              下一页 <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
