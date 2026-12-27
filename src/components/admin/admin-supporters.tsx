'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, ImageUp, LoaderCircle, Pencil, Plus, RefreshCw, Save, Trash2, TriangleAlert, X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

interface Supporter {
  id: number;
  displayName: string;
  avatarUrl: string;
  message: string;
  badge: string;
  amountLabel: string;
  isVisible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface SupporterForm {
  id: number | null;
  displayName: string;
  avatarUrl: string;
  message: string;
  badge: string;
  amountLabel: string;
  isVisible: boolean;
  sortOrder: number;
}

const EMPTY_FORM: SupporterForm = {
  id: null,
  displayName: '',
  avatarUrl: '',
  message: '',
  badge: '赞赏牌友',
  amountLabel: '',
  isVisible: true,
  sortOrder: 0,
};

function formFrom(s: Supporter): SupporterForm {
  return {
    id: s.id,
    displayName: s.displayName,
    avatarUrl: s.avatarUrl,
    message: s.message,
    badge: s.badge,
    amountLabel: s.amountLabel,
    isVisible: s.isVisible,
    sortOrder: s.sortOrder,
  };
}

export function AdminSupporters() {
  const [supporters, setSupporters] = useState<Supporter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<SupporterForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(form !== null);

  useEffect(() => {
    if (!form) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setForm(null);
        setError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [form, busy]);

  const closeForm = () => {
    if (busy) return;
    setForm(null);
    setError(null);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/supporters', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; supporters?: Supporter[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      setSupporters(json.supporters ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = (p: Partial<SupporterForm>) => setForm((prev) => (prev ? { ...prev, ...p } : prev));

  const uploadAvatar = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('无法读取图片'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/supporters/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !json.ok || !json.url) throw new Error(json.error ?? '头像上传失败');
      patch({ avatarUrl: json.url });
    } catch (err) {
      setError(err instanceof Error ? err.message : '头像上传失败');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!form || busy) return;
    if (!form.displayName.trim()) {
      setError('显示名称不能为空');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        displayName: form.displayName.trim(),
        avatarUrl: form.avatarUrl.trim(),
        message: form.message.trim(),
        badge: form.badge.trim() || '赞赏牌友',
        amountLabel: form.amountLabel.trim(),
        isVisible: form.isVisible,
        sortOrder: Number.isFinite(Number(form.sortOrder)) ? Math.trunc(Number(form.sortOrder)) : 0,
      };
      const res = form.id
        ? await fetch('/api/admin/supporters', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: form.id, ...payload }),
          })
        : await fetch('/api/admin/supporters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '保存失败');
      setNotice(form.id ? '已保存赞赏者信息' : '已添加赞赏者');
      setForm(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const toggleVisible = async (s: Supporter) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/supporters', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: s.id, isVisible: !s.isVisible }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '操作失败');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Supporter) => {
    if (!window.confirm(`确定从赞赏墙删除「${s.displayName}」吗？`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/supporters?id=${s.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      setNotice(`已删除 ${s.displayName}`);
      if (form?.id === s.id) setForm(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] leading-relaxed text-muted">
          赞赏墙展示在首页底部（弱化样式）。头像支持上传压缩或填写图片地址；显示名称、留言、徽章与排序均可随时修改，隐藏后不在首页展示。
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
          </button>
          <button
            type="button"
            onClick={() => {
              setForm({ ...EMPTY_FORM, sortOrder: (supporters[supporters.length - 1]?.sortOrder ?? 0) + 10 });
              setError(null);
              setNotice(null);
            }}
            className="btn btn-sm btn-primary"
          >
            <Plus size={14} /> 添加赞赏者
          </button>
        </div>
      </div>

      {error && !form && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">{notice}</div>}

      {form && (
        <div
          className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/55 p-4 py-8 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="supporter-editor-title"
          data-supporter-editor
          onClick={(e) => {
            if (e.target === e.currentTarget) closeForm();
          }}
        >
          <div className="animate-pop my-auto flex max-h-[calc(100dvh-4rem)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <h2 id="supporter-editor-title" className="flex items-center gap-2 font-display text-[20px] font-bold tracking-tight text-ink">
                  <Heart size={17} className="text-gold" /> {form.id ? `编辑赞赏者：${form.displayName || '未命名'}` : '添加赞赏者'}
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">修改后保存即可生效；隐藏后不在首页赞赏墙展示。</p>
              </div>
              <button type="button" onClick={closeForm} disabled={busy} className="btn-icon h-8 w-8 shrink-0" aria-label="关闭赞赏者编辑弹窗" title="关闭（Esc）">
                <X size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">
                显示名称 <span className="text-danger">*</span>
              </span>
              <input value={form.displayName} onChange={(e) => patch({ displayName: e.target.value })} maxLength={30} className="input" placeholder="如：张三 / 匿名牌友 A" />
            </label>
            <label className="block">
              <span className="label">徽章文案</span>
              <input value={form.badge} onChange={(e) => patch({ badge: e.target.value })} maxLength={20} className="input" placeholder="赞赏牌友" />
            </label>
            <label className="block">
              <span className="label">金额 / 档位（可选）</span>
              <input value={form.amountLabel} onChange={(e) => patch({ amountLabel: e.target.value })} maxLength={20} className="input" placeholder="如：¥50 / 创始支持" />
            </label>
            <label className="block sm:col-span-2">
              <span className="label">留言（可选，展示在名字下方）</span>
              <input value={form.message} onChange={(e) => patch({ message: e.target.value })} maxLength={120} className="input" placeholder="如：祝 Hayato 越办越好" />
            </label>
            <label className="block">
              <span className="label">排序（越小越靠前）</span>
              <input type="number" value={form.sortOrder} onChange={(e) => patch({ sortOrder: Number(e.target.value) })} className="input" />
            </label>
            <div className="sm:col-span-2">
              <span className="label">头像</span>
              <div className="flex flex-wrap items-center gap-3">
                {form.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.avatarUrl} alt="头像预览" className="h-14 w-14 rounded-full border border-line object-cover" />
                ) : (
                  <span className="flex h-14 w-14 items-center justify-center rounded-full border border-dashed border-line bg-surface-2 text-muted">
                    <ImageUp size={18} />
                  </span>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadAvatar(file);
                    e.target.value = '';
                  }}
                />
                <button type="button" className="btn btn-sm btn-surface" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <ImageUp size={13} />} {uploading ? '上传中…' : '上传头像'}
                </button>
                <input
                  value={form.avatarUrl}
                  onChange={(e) => patch({ avatarUrl: e.target.value })}
                  className="input min-w-48 flex-1 font-mono text-[12px]"
                  placeholder="/supporters/xxx.jpg 或 https://..."
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 self-end pb-2 text-[13px] text-ink">
              <input type="checkbox" checked={form.isVisible} onChange={(e) => patch({ isVisible: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" />
              在首页赞赏墙展示
            </label>
          </div>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
              <button type="button" className="btn btn-sm btn-ghost" onClick={closeForm} disabled={busy}>
                取消
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={busy || uploading}>
                {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : form.id ? <Save size={13} /> : <Plus size={13} />}
                {form.id ? '保存修改' : '添加'}
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && supporters.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin-slow" /> 正在加载赞赏墙…
        </div>
      ) : supporters.length === 0 ? (
        <div className="card px-5 py-10 text-center text-[13px] text-muted">还没有赞赏者，点击右上角「添加赞赏者」。</div>
      ) : (
        <ul className="space-y-2.5">
          {supporters.map((s) => (
            <li key={s.id} className={`card flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${s.isVisible ? '' : 'opacity-65'}`}>
              <div className="flex min-w-0 items-center gap-3">
                {s.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.avatarUrl} alt={s.displayName} className="h-11 w-11 shrink-0 rounded-full border border-line object-cover" />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold-soft font-display text-[15px] font-bold text-gold">
                    {(s.displayName || '?').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{s.displayName}</span>
                    {s.badge && <span className="rounded-full bg-gold-soft/70 px-2 py-0.5 text-[11px] font-medium text-gold">{s.badge}</span>}
                    {!s.isVisible && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted">已隐藏</span>}
                    <span className="text-[11px] text-muted tnum">排序 {s.sortOrder}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11.5px] text-muted">
                    {s.amountLabel && <span>{s.amountLabel}</span>}
                    {s.message && <span className="truncate">「{s.message}」</span>}
                    {!s.avatarUrl && <span>无头像</span>}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className="btn btn-sm btn-surface" onClick={() => void toggleVisible(s)} disabled={busy}>
                  {s.isVisible ? '隐藏' : '展示'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-surface"
                  onClick={() => {
                    setForm(formFrom(s));
                    setError(null);
                    setNotice(null);
                  }}
                >
                  <Pencil size={13} /> 编辑
                </button>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => void remove(s)} disabled={busy}>
                  <Trash2 size={13} /> 删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
