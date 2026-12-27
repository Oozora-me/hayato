'use client';

import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Pencil, Plus, RefreshCw, Save, Tag, Trash2, TriangleAlert, X } from 'lucide-react';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

interface AdminTagRow {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  sortOrder: number;
  usageCount: number;
}

interface TagModalState {
  mode: 'create' | 'edit';
  id: number | null;
  slug: string;
  name: string;
  category: string;
  description: string;
  sortOrder: number;
}

export function AdminTags() {
  const [tags, setTags] = useState<AdminTagRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [modal, setModal] = useState<TagModalState | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useBodyScrollLock(modal !== null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/tags', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; tags?: AdminTagRow[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      setTags(Array.isArray(json.tags) ? json.tags : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setModal(null);
        setModalError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, saving]);

  const openCreate = () => {
    setError(null);
    setNotice(null);
    setModalError(null);
    setModal({
      mode: 'create',
      id: null,
      slug: '',
      name: '',
      category: '叫牌',
      description: '',
      sortOrder: tags.reduce((max, t) => Math.max(max, t.sortOrder), 0) + 10,
    });
  };

  const openEdit = (tag: AdminTagRow) => {
    setError(null);
    setNotice(null);
    setModalError(null);
    setModal({
      mode: 'edit',
      id: tag.id,
      slug: tag.slug,
      name: tag.name,
      category: tag.category,
      description: tag.description,
      sortOrder: tag.sortOrder,
    });
  };

  const closeModal = () => {
    if (saving) return;
    setModal(null);
    setModalError(null);
  };

  const patchModal = (patch: Partial<TagModalState>) => setModal((prev) => (prev ? { ...prev, ...patch } : prev));

  const save = async () => {
    if (!modal || saving) return;
    if (modal.mode === 'create' && !modal.slug.trim()) {
      setModalError('请填写标签标识');
      return;
    }
    if (!modal.name.trim()) {
      setModalError('请填写标签名称');
      return;
    }
    setSaving(true);
    setModalError(null);
    try {
      const res =
        modal.mode === 'edit' && modal.id !== null
          ? await fetch('/api/admin/tags', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: modal.id,
                name: modal.name.trim(),
                category: modal.category.trim() || '通用',
                description: modal.description.trim(),
                sortOrder: modal.sortOrder,
              }),
            })
          : await fetch('/api/admin/tags', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                slug: modal.slug.trim().toLowerCase(),
                name: modal.name.trim(),
                category: modal.category.trim() || '通用',
                description: modal.description.trim(),
                sortOrder: modal.sortOrder,
              }),
            });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; tag?: AdminTagRow; error?: string };
      if (!res.ok || !json.ok || !json.tag) throw new Error(json.error ?? `保存失败（HTTP ${res.status}）`);
      const saved = json.tag;
      setTags((prev) =>
        [...prev.filter((t) => t.id !== saved.id), saved].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
      );
      setModal(null);
      setNotice(modal.mode === 'edit' ? `已保存标签「${saved.name}」` : `已新增标签「${saved.name}」`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (tag: AdminTagRow) => {
    if (tag.usageCount > 0) {
      setError(`标签「${tag.name}」已被 ${tag.usageCount} 副牌使用，无法删除；可修改名称或先取消相关牌局的标签。`);
      return;
    }
    if (!window.confirm(`确定删除标签「${tag.name}」吗？删除后打标时不再可选。`)) return;
    setDeletingId(tag.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/tags?id=${tag.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `删除失败（HTTP ${res.status}）`);
      setTags((prev) => prev.filter((t) => t.id !== tag.id));
      setNotice(`已删除标签「${tag.name}」`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4" data-admin-tags>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-[13px] leading-relaxed text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Tag size={14} className="text-primary" />
            维护牌例手动打标可选的标签目录；名称、分类、说明与排序修改后，牌局与本地牌库的下一次读取会使用新目录。
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
          </button>
          <button type="button" onClick={openCreate} className="btn btn-sm btn-primary">
            <Plus size={13} /> 新建标签
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      )}
      {notice && <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-success">{notice}</div>}

      {loading && tags.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin-slow" /> 正在读取标签…
        </div>
      ) : tags.length === 0 ? (
        <div className="card flex flex-col items-center px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
            <Tag size={20} />
          </span>
          <div className="mt-3 text-[15px] font-semibold text-ink">还没有牌例标签</div>
          <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">新建标签后，有牌集编辑权限的用户即可在牌局里手动打标。</p>
          <button type="button" onClick={openCreate} className="btn btn-sm btn-primary mt-4">
            <Plus size={13} /> 新建第一个标签
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {tags.map((tag) => (
            <div key={tag.id} className="card flex flex-wrap items-start justify-between gap-3 px-4 py-3.5" data-admin-tag-row={tag.slug}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-[16px] font-bold tracking-tight text-ink">{tag.name}</span>
                  <span className="inline-flex items-center rounded-full border border-line bg-surface-2/60 px-2 py-0.5 text-[11px] text-ink-2">
                    {tag.category}
                  </span>
                  <code className="font-mono text-[11.5px] text-muted">{tag.slug}</code>
                  <span className="text-[11.5px] text-muted">排序 {tag.sortOrder}</span>
                  <span className={`text-[11.5px] ${tag.usageCount > 0 ? 'text-primary' : 'text-muted'}`} data-admin-tag-usage>
                    {tag.usageCount > 0 ? `已用于 ${tag.usageCount} 副牌` : '尚未使用'}
                  </span>
                </div>
                {tag.description && <p className="mt-1 text-[12px] leading-relaxed text-ink-2">{tag.description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={() => openEdit(tag)} className="btn btn-sm btn-surface">
                  <Pencil size={13} /> 编辑
                </button>
                <button
                  type="button"
                  onClick={() => void remove(tag)}
                  disabled={deletingId === tag.id || tag.usageCount > 0}
                  title={tag.usageCount > 0 ? `已被 ${tag.usageCount} 副牌使用，无法删除` : '删除标签'}
                  className="btn btn-sm btn-danger"
                >
                  {deletingId === tag.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Trash2 size={13} />} 删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modal && (
        <div
          className="fixed inset-0 z-[130] flex items-end justify-center bg-[rgba(10,16,13,0.58)] backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tag-editor-title"
          data-admin-tag-modal
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-[var(--shadow-float)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <div className="eyebrow inline-flex items-center gap-1.5">
                  <Tag size={13} /> 牌例标签
                </div>
                <h2 id="tag-editor-title" className="mt-1 font-display text-[21px] font-bold leading-tight tracking-tight text-ink">
                  {modal.mode === 'edit' ? `编辑标签：${modal.name || '未命名'}` : '新建标签'}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  {modal.mode === 'edit' ? '标识（slug）创建后不可修改，避免影响已保存的本地牌库标签。' : '标识用于程序与本地牌库识别，创建后不可修改；名称、分类、说明与排序可随时调整。'}
                </p>
              </div>
              <button type="button" onClick={closeModal} disabled={saving} className="btn-icon h-8 w-8 shrink-0" aria-label="关闭标签弹窗" title="关闭（Esc）">
                <X size={15} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">
                    标签标识（slug）{modal.mode === 'create' && <span className="text-danger"> *</span>}
                  </span>
                  <input
                    value={modal.slug}
                    onChange={(e) => patchModal({ slug: e.target.value })}
                    disabled={modal.mode === 'edit'}
                    placeholder="如 stayman"
                    className="input font-mono text-[12.5px] disabled:cursor-not-allowed disabled:opacity-60"
                    spellCheck={false}
                  />
                  <span className="mt-1 block text-[11px] text-muted">仅小写字母、数字与连字符，以字母或数字开头</span>
                </label>
                <label className="block">
                  <span className="label">
                    名称<span className="text-danger"> *</span>
                  </span>
                  <input
                    value={modal.name}
                    onChange={(e) => patchModal({ name: e.target.value })}
                    maxLength={24}
                    placeholder="如 Stayman"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">分类</span>
                  <input
                    value={modal.category}
                    onChange={(e) => patchModal({ category: e.target.value })}
                    maxLength={20}
                    placeholder="叫牌 / 做庄 / 防守"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">排序（越小越靠前）</span>
                  <input
                    type="number"
                    min={0}
                    max={9999}
                    value={modal.sortOrder}
                    onChange={(e) => patchModal({ sortOrder: Number(e.target.value) || 0 })}
                    className="input tnum"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="label">说明</span>
                  <input
                    value={modal.description}
                    onChange={(e) => patchModal({ description: e.target.value })}
                    maxLength={120}
                    placeholder="鼠标悬停时说明适用场景"
                    className="input"
                  />
                </label>
              </div>
              {modalError && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
              <button type="button" className="btn btn-sm btn-ghost" onClick={closeModal} disabled={saving}>
                取消
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving}>
                {saving ? <LoaderCircle size={14} className="animate-spin-slow" /> : modal.mode === 'edit' ? <Save size={14} /> : <Plus size={14} />}
                {saving ? '保存中…' : modal.mode === 'edit' ? '保存修改' : '创建标签'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
