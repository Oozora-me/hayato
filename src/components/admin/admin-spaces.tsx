'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, LoaderCircle, Pencil, RefreshCw, Trash2, TriangleAlert, Upload, UserPlus } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { Switch } from '@/components/switch';
import { ToastViewport, useToast } from '@/components/toast';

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
  const [spaces, setSpaces] = useState<AdminSpaceRow[]>([]);
  const [users, setUsers] = useState<SimpleUser[]>([]);
  const { toast, show: showToast, dismiss: dismissToast } = useToast(3200);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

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

  const patchSpace = async (space: AdminSpaceRow, patch: Partial<Pick<AdminSpaceRow, 'isPublic' | 'allowRegister' | 'allowMemberUpload'>>, okText: string) => {
    if (busyKey) return;
    setBusyKey(`${space.id}:settings`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/spaces/${space.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '保存失败');
      showToast(okText);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusyKey(null);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] leading-relaxed text-muted">
          配置空间的公开 / 注册 / 允许上传开关，并维护成员角色（owner / editor / viewer）。「允许上传」是空间总开关：关闭后空间内所有牌集（含个人牌集与已开启上传的普通牌集）都不会出现在上传目标中。个人牌集始终仅由本人与站点管理员编辑；空间 owner / editor 可见公开的成员个人牌集。
        </p>
        <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
          {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
        </button>
      </div>

      {error && (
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
        <ul className="space-y-4">
          {spaces.map((s) => {
            const settingBusy = busyKey === `${s.id}:settings`;
            return (
              <li key={s.id} className="card p-4 sm:p-5" data-admin-space-card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-[21px] font-bold tracking-tight text-ink">{s.title}</h3>
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-muted">{s.slug}</span>
                    </div>
                    {s.subtitle && <p className="mt-0.5 text-[12.5px] text-ink-2">{s.subtitle}</p>}
                    {s.description && <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted">{s.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {settingBusy && <LoaderCircle size={14} className="animate-spin-slow text-muted" aria-label="正在保存空间设置" />}
                    <span className="chip shrink-0">{s.members.length} 位成员</span>
                  </div>
                </div>

                <div className="mt-3 grid gap-2 border-t border-line/70 pt-3 sm:grid-cols-3">
                  <SettingSwitch
                    label="公开空间"
                    hint={s.isPublic ? '所有人可浏览空间与公开牌集' : '仅空间成员与站点管理员可见'}
                    checked={s.isPublic}
                    onChange={() =>
                      void patchSpace(s, { isPublic: !s.isPublic }, `空间「${s.title}」已设为${s.isPublic ? '私密' : '公开'}（仅成员与管理员可见）`)
                    }
                    disabled={settingBusy}
                    title="公开空间所有人可浏览；私密空间仅空间成员与站点管理员可见"
                  />
                  <SettingSwitch
                    label="开放注册"
                    hint={s.allowRegister ? '新用户注册时可选择该空间' : '不开放新用户注册'}
                    checked={s.allowRegister}
                    onChange={() => void patchSpace(s, { allowRegister: !s.allowRegister }, `空间「${s.title}」已${s.allowRegister ? '关闭' : '开放'}注册`)}
                    disabled={settingBusy}
                    title="开放注册后，新用户注册时可选择该空间作为主空间并自动加入"
                  />
                  <SettingSwitch
                    label="允许上传"
                    hint={s.allowMemberUpload ? '成员可建个人牌集，空间内开启上传的牌集可接收上传' : '空间内所有牌集均不可作为上传目标'}
                    checked={s.allowMemberUpload}
                    onChange={() =>
                      void patchSpace(
                        s,
                        { allowMemberUpload: !s.allowMemberUpload },
                        `空间「${s.title}」已${s.allowMemberUpload ? '关闭' : '开启'}上传`,
                      )
                    }
                    disabled={settingBusy}
                    title="空间上传总开关：关闭后空间内所有牌集（含个人牌集与开启上传的普通牌集）都无法接收上传"
                  />
                </div>

                <div className="mt-4" data-admin-space-collections>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">关联牌集</div>
                    <span className="text-[11.5px] text-muted">{s.collections.length} 个</span>
                  </div>
                  {s.collections.length === 0 ? (
                    <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-[12.5px] text-muted">还没有关联牌集。</div>
                  ) : (
                    <ul className="mt-2 grid gap-2 lg:grid-cols-2">
                      {s.collections.map((c) => {
                        const uploadActive = c.allowUpload && s.allowMemberUpload;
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
                                {c.allowUpload && !s.allowMemberUpload && (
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
                                  onClick={() => onEditCollection(c.id)}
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
                </div>

                <div className="mt-4">
                  <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">空间成员</div>
                  {s.members.length === 0 ? (
                    <div className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-[12.5px] text-muted">还没有成员。</div>
                  ) : (
                    <ul className="mt-2 divide-y divide-line/70 rounded-xl border border-line">
                      {s.members.map((m) => {
                        const memberBusy = busyKey === `${s.id}:member:${m.userId}`;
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
                                onChange={(e) => void updateMemberRole(s, m, e.target.value as 'owner' | 'editor' | 'viewer')}
                                disabled={memberBusy || busyKey !== null}
                                title={`修改 ${m.displayName} 的空间角色`}
                                aria-label={`修改 ${m.displayName} 的空间角色`}
                              >
                                <option value="viewer">{ROLE_LABEL.viewer}</option>
                                <option value="editor">{ROLE_LABEL.editor}</option>
                                <option value="owner">{ROLE_LABEL.owner}</option>
                              </SelectField>
                              <button
                                type="button"
                                onClick={() => void removeMember(s, m)}
                                disabled={memberBusy || busyKey !== null}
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
                    space={s}
                    users={users}
                    onAdded={async () => {
                      showToast(`已更新「${s.title}」的成员`);
                      await load();
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ToastViewport toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
