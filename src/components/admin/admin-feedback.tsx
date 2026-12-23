'use client';

import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, MessageSquareText, RefreshCw, Trash2 } from 'lucide-react';

interface FeedbackItem {
  id: number;
  message: string;
  contact: string;
  page: string;
  createdAt: string;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 管理后台「反馈」标签：查看与删除访客反馈 */
export function AdminFeedback() {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/feedback', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; items?: FeedbackItem[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      setItems(json.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (id: number) => {
    if (!window.confirm('确定删除这条反馈吗？')) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/feedback?id=${id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      setItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] text-muted">
          共 {items.length} 条反馈 · 来自网站右下角「反馈」入口
        </div>
        <button type="button" onClick={() => void load()} className="btn btn-sm btn-surface" disabled={loading}>
          {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />}
          刷新
        </button>
      </div>

      {error && <div className="rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">{error}</div>}

      {loading && items.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin-slow" />
          正在加载反馈…
        </div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-5 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
            <MessageSquareText size={19} />
          </span>
          <div className="text-[14px] font-semibold text-ink">还没有反馈</div>
          <p className="max-w-sm text-[12.5px] leading-relaxed text-muted">访客在网站右下角提交的反馈会出现在这里。</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((it) => (
            <li key={it.id} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-ink">{it.message}</p>
                <button
                  type="button"
                  onClick={() => void remove(it.id)}
                  disabled={deletingId === it.id}
                  className="btn btn-sm btn-ghost shrink-0 text-danger hover:bg-danger-soft/60"
                  title="删除这条反馈"
                >
                  {deletingId === it.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Trash2 size={13} />}
                  删除
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                <span className="tnum">{fmtTime(it.createdAt)}</span>
                {it.contact && <span>联系方式：{it.contact}</span>}
                {it.page && <span className="font-mono">来自 {it.page}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
