'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, LoaderCircle, Pencil, Plus, RefreshCw, Save, Trash2, TriangleAlert, Upload, UserPlus, X } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { Switch } from '@/components/switch';
import { ToastViewport, useToast } from '@/components/toast';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

interface AdminSpaceMember {
  userId: number;
  username: string;
  displayName: string;
  role: 'owner' | 'editor' | 'viewer';
  isPrimary: boolean;
  joinedAt: string;
}

interface AdminSpaceCollection {
  id: number;
  slug: string;
  title: string;
  isPersonal: boolean;
  isPublic: boolean;
  allowUpload: boolean;
  ownerUserId: number | null;
  ownerName: string;
}

interface AdminSpaceRow {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  isPublic: boolean;
  allowRegister: boolean;
  allowMemberUpload: boolean;
  sortOrder: number;
  members: AdminSpaceMember[];
  collections: AdminSpaceCollection[];
}

interface SimpleUser {
  id: number;
  username: string;
  displayName: string;
  role: 'user' | 'admin';
  status: 'active' | 'disabled';
}

interface SpaceSettingsForm {
  isPublic: boolean;
  allowRegister: boolean;
  allowMemberUpload: boolean;
}

interface SpaceCreateForm extends SpaceSettingsForm {
  title: string;
  slug: string;
  subtitle: string;
  description: string;
}

const EMPTY_CREATE_FORM: SpaceCreateForm = {
  title: '',
  slug: '',
  subtitle: '',
  description: '',
  isPublic: true,
  allowRegister: false,
  allowMemberUpload: true,
};

const SPACE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BUILTIN_SPACE_SLUGS = new Set(['pro-events', 'oozora', 'hegong']);

const ROLE_LABEL: Record<string, string> = { owner: '所有者', editor: '编辑者', viewer: '只读成员' };

function SettingSwitch({
  label,
  hint,
  checked,
  onChange,
  disabled,
  title,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  title: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
        checked ? 'border-primary/35 bg-primary-soft/40' : 'border-line bg-surface-2/40'
      }`}
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-ink">{label}</span>
        <span className="mt-0.5 block text-[11px] leading-snug text-muted">{hint}</span>
      </span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} title={title} />
    </div>
  );
}

function AddMemberRow({
  space,
  users,
  onAdded,
}: {
  space: AdminSpaceRow;
  users: SimpleUser[];
  onAdded: () => Promise<void>;
}) {
  const memberIds = new Set(space.members.map((m) => m.userId));
  const candidates = users.filter((u) => !memberIds.has(u.id));
  const [userId, setUserId] = useState<string>(candidates[0] ? String(candidates[0].id) : '');
  const [role, setRole] = useState<'owner' | 'editor' | 'viewer'>('viewer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (userId && candidates.some((u) => String(u.id) === userId)) return;
    setUserId(candidates[0] ? String(candidates[0].id) : '');
  }, [candidates, userId]);

  const add = async () => {
    if (!userId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${space.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: Number(userId), role }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '添加失败');
      await onAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : '添加失败');
    } finally {
      setBusy(false);
    }
  };

  if (candidates.length === 0) {
    return <div className="mt-3 rounded-xl border border-dashed border-line px-3 py-2.5 text-[12px] text-muted">所有已注册用户都已加入该空间。</div>;
  }

  return (
    <div className="mt-3 border-t border-line/70 pt-3">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_auto] sm:items-end">
        <label className="block min-w-0">
          <span className="label">添加已有用户</span>
          <SelectField
            wrapperClassName="block w-full"
            className="input h-10 w-full py-0 pr-9 text-[13px]"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            title="选择要加入空间的用户"
          >
            {candidates.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName} (@{u.username}){u.status === 'disabled' ? ' · 已禁用' : ''}
              </option>
            ))}
          </SelectField>
        </label>
        <label className="block min-w-0">
          <span className="label">角色</span>
          <SelectField
            wrapperClassName="block w-full"
            className="input h-10 w-full py-0 pr-9 text-[13px]"
            value={role}
            onChange={(e) => setRole(e.target.value as 'owner' | 'editor' | 'viewer')}
            title="选择空间角色"
          >
            <option value="viewer">只读成员</option>
            <option value="editor">编辑者</option>
            <option value="owner">所有者</option>
          </SelectField>
        </label>
        <button type="button" onClick={() => void add()} disabled={busy || !userId} className="btn btn-primary h-10 shrink-0 px-5">
          {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <UserPlus size={13} />} 添加
        </button>
      </div>
      {error && <div className="mt-2 text-[12px] text-danger">{error}</div>}
    </div>
  );
}

export function AdminSpaces({ onEditCollection }: { onEditCollection?: (collectionId: number) => void }) {
  const router = useRouter();
  const [spaces, setSpaces] = useState<AdminSpaceRow[]>([]);
  const [users, setUsers] = useState<SimpleUser[]>([]);
  const { toast, show: showToast, dismiss: dismissToast } = useToast(3200);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<SpaceSettingsForm | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<SpaceCreateForm | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const editingSpace = useMemo(() => spaces.find((s) => s.id === editingId) ?? null, [spaces, editingId]);
  useBodyScrollLock(editingSpace !== null || createOpen);

  const closeEditor = () => {
    if (savingSettings || deleting) return;
    setEditingId(null);
    setEditForm(null);
    setError(null);
  };

  const closeCreate = () => {
    if (creating) return;
    setCreateOpen(false);
    setCreateForm(null);
    setError(null);
  };

  const openCreate = () => {
    setCreateOpen(true);
    setCreateForm({ ...EMPTY_CREATE_FORM });
    setError(null);
  };

  useEffect(() => {
    if (!editingSpace) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingSettings && !deleting && busyKey === null) closeEditor();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingSpace, savingSettings, deleting, busyKey]);

  useEffect(() => {
    if (!createOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) {
        setCreateOpen(false);
        setCreateForm(null);
        setError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createOpen, creating]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [spaceRes, userRes] = await Promise.all([
        fetch('/api/admin/spaces', { cache: 'no-store' }),
        fetch('/api/admin/users', { cache: 'no-store' }),
      ]);
      const spaceJson = (await spaceRes.json().catch(() => ({}))) as { ok?: boolean; spaces?: AdminSpaceRow[]; error?: string };
      const userJson = (await userRes.json().catch(() => ({}))) as { ok?: boolean; users?: SimpleUser[]; error?: string };
      if (!spaceRes.ok || !spaceJson.ok) throw new Error(spaceJson.error ?? `加载空间失败（HTTP ${spaceRes.status}）`);
      if (!userRes.ok || !userJson.ok) throw new Error(userJson.error ?? `加载用户失败（HTTP ${userRes.status}）`);
      setSpaces(spaceJson.spaces ?? []);
      setUsers(userJson.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openEditor = (space: AdminSpaceRow) => {
    setEditingId(space.id);
    setEditForm({ isPublic: space.isPublic, allowRegister: space.allowRegister, allowMemberUpload: space.allowMemberUpload });
    setError(null);
  };

  const settingsDirty = Boolean(
    editingSpace &&
      editForm &&
      (editingSpace.isPublic !== editForm.isPublic ||
        editingSpace.allowRegister !== editForm.allowRegister ||
        editingSpace.allowMemberUpload !== editForm.allowMemberUpload),
  );

  const saveSettings = async () => {
    if (!editingSpace || !editForm || savingSettings || !settingsDirty) return;
    setSavingSettings(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${editingSpace.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '保存失败');
      showToast(`空间「${editingSpace.title}」设置已保存`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingSettings(false);
    }
  };

  const updateMemberRole = async (space: AdminSpaceRow, member: AdminSpaceMember, role: 'owner' | 'editor' | 'viewer') => {
    if (busyKey) return;
    setBusyKey(`${space.id}:member:${member.userId}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${space.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.userId, role }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '更新失败');
      showToast(`已更新 ${member.displayName} 在「${space.title}」的角色`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失败');
    } finally {
      setBusyKey(null);
    }
  };

  const removeMember = async (space: AdminSpaceRow, member: AdminSpaceMember) => {
    if (!window.confirm(`确定将「${member.displayName}」移出空间「${space.title}」吗？其已创建的个人牌集不会被删除，但将无法继续上传。`)) return;
    if (busyKey) return;
    setBusyKey(`${space.id}:member:${member.userId}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${space.id}/members?userId=${member.userId}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '移除失败');
      showToast(`已将 ${member.displayName} 移出「${space.title}」`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '移除失败');
    } finally {
      setBusyKey(null);
    }
  };

  const submitCreate = async () => {
    if (!createForm || creating) return;
    const title = createForm.title.trim();
    const slug = createForm.slug.trim().toLowerCase();
    if (!title) {
      setError('空间名称不能为空');
      return;
    }
    if (!SPACE_SLUG_RE.test(slug) || slug.length < 2 || slug.length > 40) {
      setError('URL 标识需为 2-40 位小写字母、数字与连字符，且不能以连字符开头或结尾');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/spaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          slug,
          subtitle: createForm.subtitle.trim(),
          description: createForm.description.trim(),
          isPublic: createForm.isPublic,
          allowRegister: createForm.allowRegister,
          allowMemberUpload: createForm.allowMemberUpload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '创建失败');
      setCreateOpen(false);
      setCreateForm(null);
      showToast(`空间「${title}」已创建`);
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  const removeSpace = async (space: AdminSpaceRow) => {
    if (deleting || busyKey !== null || savingSettings) return;
    const memberNote = space.members.length > 0 ? `\n该空间的 ${space.members.length} 位成员关系会一并移除。` : '';
    if (
      !window.confirm(
        `确定删除空间「${space.title}」（${space.slug}）吗？删除后不可恢复。${memberNote}`,
      )
    ) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${space.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      setEditingId(null);
      setEditForm(null);
      showToast(`空间「${space.title}」已删除`);
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] leading-relaxed text-muted">
          配置空间的公开 / 注册 / 允许上传开关，并维护成员角色（owner / editor / viewer）。「允许上传」是空间总开关：关闭后空间内所有牌集（含个人牌集与已开启上传的普通牌集）都不会出现在上传目标中。点击卡片右侧「编辑空间」在弹窗中修改设置与成员；右上角可新建空间，编辑弹窗中可删除空空间。
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={openCreate} className="btn btn-sm btn-primary" data-admin-space-create>
            <Plus size={13} /> 新建空间
          </button>
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
          </button>
        </div>
      </div>

      {error && !editingSpace && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {loading && spaces.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin-slow" /> 正在加载空间…
        </div>
      ) : (
        <ul className="space-y-3">
          {spaces.map((s) => (
            <li key={s.id} className="card p-4 sm:p-5" data-admin-space-card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-[21px] font-bold tracking-tight text-ink">{s.title}</h3>
                    <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-muted">{s.slug}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        s.isPublic ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {s.isPublic ? '公开空间' : '私密空间'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        s.allowRegister ? 'bg-gold-soft text-gold' : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {s.allowRegister ? '开放注册' : '不开放注册'}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        s.allowMemberUpload ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {s.allowMemberUpload ? '允许上传' : '禁止上传'}
                    </span>
                  </div>
                  {s.subtitle && <p className="mt-0.5 text-[12.5px] text-ink-2">{s.subtitle}</p>}
                  {s.description && <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted">{s.description}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                    <span>{s.members.length} 位成员</span>
                    <span>{s.collections.length} 个关联牌集</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditor(s)}
                  className="btn btn-sm btn-surface shrink-0"
                  data-admin-space-edit
                  title="编辑空间设置、成员与关联牌集"
                >
                  <Pencil size={13} /> 编辑空间
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editingSpace && editForm && (
        <div
          className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/55 p-4 py-8 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="space-editor-title"
          data-admin-space-modal
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEditor();
          }}
        >
          <div className="animate-pop my-auto flex max-h-[calc(100dvh-4rem)] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <div className="eyebrow">空间管理</div>
                <h2 id="space-editor-title" className="mt-1 flex flex-wrap items-center gap-2 font-display text-[21px] font-bold tracking-tight text-ink">
                  <span className="truncate">编辑空间：{editingSpace.title}</span>
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-normal text-muted">{editingSpace.slug}</span>
                </h2>
                {editingSpace.subtitle && <p className="mt-0.5 text-[12px] text-ink-2">{editingSpace.subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={closeEditor}
                disabled={savingSettings}
                className="btn-icon h-8 w-8 shrink-0"
                aria-label="关闭空间编辑弹窗"
                title="关闭（Esc）"
              >
                <X size={15} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <section>
                <h3 className="text-[13px] font-semibold text-ink">基本设置</h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <SettingSwitch
                    label="公开空间"
                    hint={editForm.isPublic ? '所有人可浏览空间与公开牌集' : '仅空间成员与站点管理员可见'}
                    checked={editForm.isPublic}
                    onChange={() => setEditForm((f) => (f ? { ...f, isPublic: !f.isPublic } : f))}
                    disabled={savingSettings}
                    title="公开空间所有人可浏览；私密空间仅空间成员与站点管理员可见"
                  />
                  <SettingSwitch
                    label="开放注册"
                    hint={editForm.allowRegister ? '新用户注册时可选择该空间' : '不开放新用户注册'}
                    checked={editForm.allowRegister}
                    onChange={() => setEditForm((f) => (f ? { ...f, allowRegister: !f.allowRegister } : f))}
                    disabled={savingSettings}
                    title="开放注册后，新用户注册时可选择该空间作为主空间并自动加入"
                  />
                  <SettingSwitch
                    label="允许上传"
                    hint={editForm.allowMemberUpload ? '成员可建个人牌集，空间内开启上传的牌集可接收上传' : '空间内所有牌集均不可作为上传目标'}
                    checked={editForm.allowMemberUpload}
                    onChange={() => setEditForm((f) => (f ? { ...f, allowMemberUpload: !f.allowMemberUpload } : f))}
                    disabled={savingSettings}
                    title="空间上传总开关：关闭后空间内所有牌集（含个人牌集与开启上传的普通牌集）都无法接收上传"
                  />
                </div>
                {settingsDirty && (
                  <p className="mt-2 text-[11.5px] text-gold">有未保存的设置修改，点击右下角「保存设置」生效。</p>
                )}
              </section>

              <section data-admin-space-collections>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">关联牌集</h3>
                  <span className="text-[11.5px] text-muted">{editingSpace.collections.length} 个</span>
                </div>
                {editingSpace.collections.length === 0 ? (
                  <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-[12.5px] text-muted">还没有关联牌集。</div>
                ) : (
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {editingSpace.collections.map((c) => {
                      const uploadActive = c.allowUpload && editForm.allowMemberUpload;
                      return (
                        <li
                          key={c.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2.5"
                          data-admin-space-collection
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-medium text-ink">{c.title}</span>
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ${
                                  c.isPublic ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-muted'
                                }`}
                              >
                                {c.isPublic ? '公开' : '私密'}
                              </span>
                              {c.isPersonal && (
                                <span className="rounded-full bg-gold-soft/70 px-1.5 py-0.5 text-[10.5px] font-medium text-gold">
                                  个人牌集{c.ownerName ? ` · ${c.ownerName}` : ''}
                                </span>
                              )}
                              {uploadActive && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-1.5 py-0.5 text-[10.5px] font-medium text-primary">
                                  <Upload size={10} /> 允许上传
                                </span>
                              )}
                              {c.allowUpload && !editForm.allowMemberUpload && (
                                <span
                                  className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[10.5px] font-medium text-danger"
                                  title="牌集已开启「允许本地牌库上传」，但所在空间未开启「允许上传」，当前不会生效"
                                >
                                  上传开关未生效（空间已关闭）
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-muted">/{c.slug}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {onEditCollection && (
                              <button
                                type="button"
                                onClick={() => {
                                  closeEditor();
                                  onEditCollection(c.id);
                                }}
                                className="btn-icon h-7 w-7 text-muted hover:bg-surface-2 hover:text-ink"
                                title={`编辑牌集「${c.title}」`}
                                aria-label={`编辑牌集 ${c.title}`}
                              >
                                <Pencil size={12} />
                              </button>
                            )}
                            <Link
                              href={`/events/${c.slug}`}
                              target="_blank"
                              className="btn-icon h-7 w-7 text-muted hover:bg-surface-2 hover:text-ink"
                              title={`查看牌集「${c.title}」`}
                              aria-label={`查看牌集 ${c.title}`}
                            >
                              <ExternalLink size={12} />
                            </Link>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="border-t border-line/70 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">空间成员</h3>
                  <span className="text-[11.5px] text-muted">{editingSpace.members.length} 位</span>
                </div>
                {editingSpace.members.length === 0 ? (
                  <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-[12.5px] text-muted">还没有成员。</div>
                ) : (
                  <ul className="mt-2 divide-y divide-line/70 rounded-xl border border-line">
                    {editingSpace.members.map((m) => {
                      const memberBusy = busyKey === `${editingSpace.id}:member:${m.userId}`;
                      return (
                        <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                              <span className="font-medium text-ink">{m.displayName}</span>
                              <span className="text-[11.5px] text-muted">@{m.username}</span>
                              {m.isPrimary && <span className="rounded-full bg-gold-soft/70 px-1.5 py-0.5 text-[10.5px] font-medium text-gold">主空间</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <SelectField
                              wrapperClassName="inline-flex items-center"
                              className="h-8 rounded-lg border border-line bg-surface pl-2.5 pr-7 text-[12px] text-ink focus:border-gold focus:outline-none"
                              value={m.role}
                              onChange={(e) => void updateMemberRole(editingSpace, m, e.target.value as 'owner' | 'editor' | 'viewer')}
                              disabled={memberBusy || busyKey !== null || savingSettings}
                              title={`修改 ${m.displayName} 的空间角色`}
                              aria-label={`修改 ${m.displayName} 的空间角色`}
                            >
                              <option value="viewer">{ROLE_LABEL.viewer}</option>
                              <option value="editor">{ROLE_LABEL.editor}</option>
                              <option value="owner">{ROLE_LABEL.owner}</option>
                            </SelectField>
                            <button
                              type="button"
                              onClick={() => void removeMember(editingSpace, m)}
                              disabled={memberBusy || busyKey !== null || savingSettings}
                              className="btn-icon h-8 w-8 text-muted hover:bg-danger-soft hover:text-danger"
                              title={`将 ${m.displayName} 移出空间`}
                              aria-label={`将 ${m.displayName} 移出空间`}
                            >
                              {memberBusy ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Trash2 size={14} />}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <AddMemberRow
                  space={editingSpace}
                  users={users}
                  onAdded={async () => {
                    showToast(`已更新「${editingSpace.title}」的成员`);
                    await load();
                  }}
                />
              </section>

              <section className="border-t border-line/70 pt-4" data-admin-space-danger>
                <h3 className="text-[13px] font-semibold text-danger">删除空间</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
                  仅支持删除没有普通牌集、且个人牌集里没有牌局的空空间；内置空间不可删除。删除后成员关系与空的个人牌集一并移除，且无法恢复。
                </p>
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => void removeSpace(editingSpace)}
                    disabled={
                      deleting ||
                      busyKey !== null ||
                      savingSettings ||
                      BUILTIN_SPACE_SLUGS.has(editingSpace.slug)
                    }
                    className="btn btn-sm btn-surface text-danger"
                    title={
                      BUILTIN_SPACE_SLUGS.has(editingSpace.slug)
                        ? '内置空间不能删除'
                        : '删除该空间，操作不可恢复'
                    }
                    data-admin-space-delete
                  >
                    {deleting ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Trash2 size={13} />} 删除空间
                  </button>
                </div>
              </section>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
              <span className="text-[11.5px] text-muted">成员调整立即生效；开关修改需点击「保存设置」。</span>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-sm btn-ghost" onClick={closeEditor} disabled={savingSettings || deleting}>
                  关闭
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveSettings()} disabled={savingSettings || deleting || !settingsDirty}>
                  {savingSettings ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Save size={14} />}
                  {savingSettings ? '保存中…' : '保存设置'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {createOpen && createForm && (
        <div
          className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/55 p-4 py-8 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="space-create-title"
          data-admin-space-create-modal
          onClick={(e) => {
            if (e.target === e.currentTarget) closeCreate();
          }}
        >
          <div className="animate-pop my-auto flex max-h-[calc(100dvh-4rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <div className="eyebrow">空间管理</div>
                <h2 id="space-create-title" className="mt-1 flex items-center gap-2 font-display text-[21px] font-bold tracking-tight text-ink">
                  <Plus size={18} /> 新建空间
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">创建后出现在空间列表与公开空间页，可继续在编辑弹窗中添加成员与关联牌集。</p>
              </div>
              <button
                type="button"
                onClick={closeCreate}
                disabled={creating}
                className="btn-icon h-8 w-8 shrink-0"
                aria-label="关闭新建空间弹窗"
                title="关闭（Esc）"
              >
                <X size={15} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
                  <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className="label">空间名称 *</span>
                  <input
                    value={createForm.title}
                    onChange={(e) => setCreateForm((f) => (f ? { ...f, title: e.target.value } : f))}
                    className="input"
                    maxLength={40}
                    placeholder="如 青年牌友空间"
                    autoComplete="off"
                    data-admin-space-title-input
                  />
                </label>
                <label className="block min-w-0">
                  <span className="label">URL 标识（slug）*</span>
                  <input
                    value={createForm.slug}
                    onChange={(e) =>
                      setCreateForm((f) => (f ? { ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') } : f))
                    }
                    className="input font-mono"
                    maxLength={40}
                    placeholder="如 youth-club"
                    autoComplete="off"
                    data-admin-space-slug-input
                  />
                  <span className="mt-1 block text-[11px] text-muted">访问路径：/spaces/{createForm.slug || 'slug'}，仅小写字母、数字与连字符</span>
                </label>
              </div>

              <label className="block">
                <span className="label">副标题</span>
                <input
                  value={createForm.subtitle}
                  onChange={(e) => setCreateForm((f) => (f ? { ...f, subtitle: e.target.value } : f))}
                  className="input"
                  maxLength={80}
                  placeholder="一句话说明空间用途（可选）"
                  autoComplete="off"
                />
              </label>

              <label className="block">
                <span className="label">空间描述</span>
                <textarea
                  value={createForm.description}
                  onChange={(e) => setCreateForm((f) => (f ? { ...f, description: e.target.value } : f))}
                  className="input min-h-20 resize-y"
                  maxLength={500}
                  placeholder="空间简介，展示在空间页（可选）"
                />
              </label>

              <div className="grid gap-2 sm:grid-cols-3">
                <SettingSwitch
                  label="公开空间"
                  hint={createForm.isPublic ? '所有人可浏览空间与公开牌集' : '仅空间成员与站点管理员可见'}
                  checked={createForm.isPublic}
                  onChange={() => setCreateForm((f) => (f ? { ...f, isPublic: !f.isPublic } : f))}
                  disabled={creating}
                  title="公开空间所有人可浏览；私密空间仅空间成员与站点管理员可见"
                />
                <SettingSwitch
                  label="开放注册"
                  hint={createForm.allowRegister ? '新用户注册时可选择该空间' : '不开放新用户注册'}
                  checked={createForm.allowRegister}
                  onChange={() => setCreateForm((f) => (f ? { ...f, allowRegister: !f.allowRegister } : f))}
                  disabled={creating}
                  title="开放注册后，新用户注册时可选择该空间作为主空间并自动加入"
                />
                <SettingSwitch
                  label="允许上传"
                  hint={createForm.allowMemberUpload ? '成员可建个人牌集，空间内开启上传的牌集可接收上传' : '空间内所有牌集均不可作为上传目标'}
                  checked={createForm.allowMemberUpload}
                  onChange={() => setCreateForm((f) => (f ? { ...f, allowMemberUpload: !f.allowMemberUpload } : f))}
                  disabled={creating}
                  title="空间上传总开关：关闭后空间内所有牌集（含个人牌集与开启上传的普通牌集）都无法接收上传"
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
              <button type="button" className="btn btn-sm btn-ghost" onClick={closeCreate} disabled={creating}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void submitCreate()}
                disabled={creating || !createForm.title.trim() || !createForm.slug.trim()}
                data-admin-space-create-submit
              >
                {creating ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Plus size={13} />}
                {creating ? '创建中…' : '创建空间'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastViewport toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
