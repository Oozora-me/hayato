'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, LoaderCircle, RefreshCw, Search, ShieldCheck, TriangleAlert, UserCheck, UserX, Users } from 'lucide-react';
import { SelectField } from '@/components/select-field';

interface AdminMembership {
  spaceId: number;
  spaceTitle: string;
  role: 'owner' | 'editor' | 'viewer';
  isPrimary: boolean;
}

interface AdminSpaceOption {
  id: number;
  slug: string;
  title: string;
}

interface AdminUserRow {
  id: number;
  username: string;
  phoneMasked: string;
  displayName: string;
  role: 'user' | 'admin';
  status: 'pending' | 'active' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
  isBuiltinAdmin: boolean;
  memberships: AdminMembership[];
}

const ROLE_LABEL: Record<string, string> = { owner: '所有者', editor: '编辑者', viewer: '只读成员' };

function fmtTime(raw: string | null): string {
  if (!raw) return '—';
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function AdminUsers({ onPendingChange }: { onPendingChange?: (count: number) => void }) {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [spaces, setSpaces] = useState<AdminSpaceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'disabled'>('all');
  const [spaceFilter, setSpaceFilter] = useState<'all' | 'none' | string>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; users?: AdminUserRow[]; spaces?: AdminSpaceOption[]; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `加载失败（HTTP ${res.status}）`);
      const list = json.users ?? [];
      setUsers(list);
      setSpaces(json.spaces ?? []);
      onPendingChange?.(list.filter((u) => u.status === 'pending').length);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [onPendingChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const bySpace = useMemo(() => {
    if (spaceFilter === 'all') return users;
    if (spaceFilter === 'none') return users.filter((u) => u.memberships.length === 0);
    return users.filter((u) => u.memberships.some((m) => String(m.spaceId) === spaceFilter));
  }, [users, spaceFilter]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bySpace.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.phoneMasked.includes(q) ||
        u.memberships.some((m) => m.spaceTitle.toLowerCase().includes(q))
      );
    });
  }, [bySpace, query, statusFilter]);

  const counts = useMemo(
    () => ({
      all: bySpace.length,
      pending: bySpace.filter((u) => u.status === 'pending').length,
      active: bySpace.filter((u) => u.status === 'active').length,
      disabled: bySpace.filter((u) => u.status === 'disabled').length,
    }),
    [bySpace],
  );

  const action = async (user: AdminUserRow, payload: { action: string; password?: string; role?: 'user' | 'admin'; spaceId?: number }, okText: string) => {
    if (busyId !== null) return;
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '操作失败');
      setNotice(okText);
      setResetId(null);
      setResetPassword('');
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input w-full pl-8"
            placeholder="搜索用户名 / 名称 / 手机号 / 空间"
            aria-label="搜索用户"
          />
        </div>
        <div className="flex items-center gap-2 text-[12.5px] text-muted">
          <span className="tnum">共 {filtered.length} / {users.length} 位用户</span>
          <button type="button" onClick={() => void load()} disabled={loading} className="btn btn-sm btn-surface">
            {loading ? <LoaderCircle size={13} className="animate-spin-slow" /> : <RefreshCw size={13} />} 刷新
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['all', `全部 ${counts.all}`],
            ['pending', `待审核 ${counts.pending}`],
            ['active', `正常 ${counts.active}`],
            ['disabled', `已禁用 ${counts.disabled}`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                statusFilter === key ? 'border-primary bg-primary text-primary-ink shadow-sm' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
              }`}
              aria-pressed={statusFilter === key}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">
          所属空间
          <SelectField
            wrapperClassName="inline-flex items-center"
            className="h-8 rounded-lg border border-line bg-surface pl-2.5 pr-7 text-[12px] text-ink focus:border-gold focus:outline-none"
            value={spaceFilter}
            onChange={(e) => setSpaceFilter(e.target.value)}
            aria-label="按空间筛选用户"
            title="按所属空间筛选用户"
          >
            <option value="all">全部空间</option>
            {spaces.map((sp) => (
              <option key={sp.id} value={String(sp.id)}>
                {sp.title}
              </option>
            ))}
            <option value="none">未加入空间</option>
          </SelectField>
        </label>
      </div>

      <p className="text-[12px] leading-relaxed text-muted">
        新注册用户默认进入「待审核」，审核通过前仅可浏览、不能上传或修改资料；审核通过后自动在其主空间创建个人牌集。空间角色与成员分配在「空间管理」中维护。
      </p>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">
          {notice}
        </div>
      )}

      {loading && users.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 px-5 py-12 text-[13px] text-muted">
          <LoaderCircle size={15} className="animate-spin-slow" /> 正在加载用户…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-5 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
            <Users size={19} />
          </span>
          <div className="text-[14px] font-semibold text-ink">{users.length === 0 ? '还没有用户' : '没有匹配的用户'}</div>
          <p className="max-w-sm text-[12.5px] leading-relaxed text-muted">
            {users.length === 0 ? '用户注册后会出现在这里；内置管理员账号会在首次启动时自动创建。' : '试试更换关键词或所属空间筛选。'}
          </p>
        </div>
      ) : (
        <ul className="space-y-3" data-admin-users-list>
          {filtered.map((u) => {
            const busy = busyId === u.id;
            const initial = (u.displayName || u.username).slice(0, 1).toUpperCase();
            const primarySpaceId = u.memberships.find((m) => m.isPrimary)?.spaceId ?? u.memberships[0]?.spaceId ?? null;
            return (
              <li key={u.id} className={`card p-4 ${u.status === 'pending' ? 'border-gold/45' : ''}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-[16px] font-bold ${u.role === 'admin' ? 'bg-gold-soft text-gold' : 'bg-primary-soft text-primary'}`}>
                      {initial}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{u.displayName}</span>
                        <span className="text-[12px] text-muted">@{u.username}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${u.role === 'admin' ? 'bg-gold-soft text-gold' : 'bg-surface-2 text-ink-2'}`}>
                          {u.role === 'admin' ? '站点管理员' : '普通用户'}
                        </span>
                        {u.isBuiltinAdmin && (
                          <span className="rounded-full bg-gold-soft/70 px-2 py-0.5 text-[11px] font-medium text-gold" title="首次启动自动创建的内置管理员，不可禁用或降级">
                            内置
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            u.status === 'active'
                              ? 'bg-success-soft text-success'
                              : u.status === 'pending'
                                ? 'bg-gold-soft text-gold'
                                : 'bg-danger-soft text-danger'
                          }`}
                        >
                          {u.status === 'active' ? '正常' : u.status === 'pending' ? '待审核' : '已禁用'}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                        <span>手机 {u.phoneMasked || '—'}</span>
                        <span className="tnum">注册 {fmtTime(u.createdAt)}</span>
                        <span className="tnum">最近登录 {fmtTime(u.lastLoginAt)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {u.memberships.length === 0 ? (
                          <span className="text-[11.5px] text-muted">未加入任何空间</span>
                        ) : (
                          u.memberships.map((m) => (
                            <span key={`${u.id}-${m.spaceId}`} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                              {m.spaceTitle} · {ROLE_LABEL[m.role] ?? m.role}
                              {m.isPrimary ? '（主）' : ''}
                            </span>
                          ))
                        )}
                      </div>
                      {spaces.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                          <span>主空间</span>
                          <SelectField
                            wrapperClassName="inline-flex items-center"
                            className="h-7 max-w-64 rounded-lg border border-line bg-surface pl-2 pr-7 text-[11.5px] text-ink focus:border-gold focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
                            value={primarySpaceId === null ? '' : String(primarySpaceId)}
                            onChange={(e) => {
                              const nextId = Number(e.target.value);
                              if (!nextId || nextId === primarySpaceId) return;
                              const nextSpace = spaces.find((sp) => sp.id === nextId);
                              const joined = u.memberships.some((m) => m.spaceId === nextId);
                              void action(
                                u,
                                { action: 'set_primary_space', spaceId: nextId },
                                joined
                                  ? `已将 ${u.displayName} 的主空间改为「${nextSpace?.title ?? ''}」`
                                  : `已将 ${u.displayName} 加入「${nextSpace?.title ?? ''}」并设为主空间`,
                              );
                            }}
                            disabled={busy}
                            aria-label={`更改 ${u.displayName} 的主空间`}
                            title="更改该用户的主空间；选择尚未加入的空间时会自动加入为只读成员"
                          >
                            {primarySpaceId === null && <option value="">请选择主空间</option>}
                            {spaces.map((sp) => {
                              const joined = u.memberships.some((m) => m.spaceId === sp.id);
                              return (
                                <option key={sp.id} value={sp.id}>
                                  {sp.title}
                                  {joined ? '' : '（未加入，选择后加入）'}
                                </option>
                              );
                            })}
                          </SelectField>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setResetId(resetId === u.id ? null : u.id);
                        setResetPassword('');
                      }}
                      className="btn btn-sm btn-surface"
                      title="由管理员为该用户设置新密码（会使其现有登录会话失效）"
                    >
                      <KeyRound size={13} /> 重置密码
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`确定将「${u.displayName}」设为${u.role === 'admin' ? '普通用户' : '站点管理员'}吗？`)) return;
                        void action(u, { action: 'set_role', role: u.role === 'admin' ? 'user' : 'admin' }, `已更新 ${u.username} 的角色`);
                      }}
                      disabled={busy || u.isBuiltinAdmin}
                      className="btn btn-sm btn-surface"
                      title={u.isBuiltinAdmin ? '内置管理员账号不可降级为普通用户' : u.role === 'admin' ? '取消站点管理员身份' : '授予站点管理员身份（可进入管理后台）'}
                    >
                      {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <ShieldCheck size={13} />}
                      {u.role === 'admin' ? '设为普通用户' : '设为管理员'}
                    </button>
                    {u.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`确定审核通过用户「${u.displayName}」吗？通过后该用户可上传牌局，并自动创建个人牌集。`)) return;
                          void action(u, { action: 'approve' }, `已审核通过 ${u.username}`);
                        }}
                        disabled={busy}
                        className="btn btn-sm btn-primary"
                        title="审核通过：开放上传与个人牌集写操作"
                      >
                        {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <UserCheck size={13} />} 审核通过
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const enabling = u.status === 'disabled';
                        const pendingReject = u.status === 'pending';
                        if (!window.confirm(
                          enabling
                            ? `确定启用用户「${u.displayName}」吗？`
                            : pendingReject
                              ? `确定拒绝并禁用待审核用户「${u.displayName}」吗？`
                              : `确定禁用用户「${u.displayName}」吗？禁用后该用户将无法登录与上传。`,
                        )) return;
                        void action(u, { action: enabling ? 'enable' : 'disable' }, enabling ? `已启用 ${u.username}` : `已禁用 ${u.username}`);
                      }}
                      disabled={busy || u.isBuiltinAdmin}
                      className={`btn btn-sm ${u.status === 'disabled' ? 'btn-primary' : 'btn-surface text-danger'}`}
                      title={u.isBuiltinAdmin ? '内置管理员账号不可禁用' : u.status === 'disabled' ? '恢复账号登录与操作权限' : '禁用账号并立即使其登录会话失效'}
                    >
                      {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : u.status === 'disabled' ? <UserCheck size={13} /> : <UserX size={13} />}
                      {u.status === 'disabled' ? '启用' : u.status === 'pending' ? '拒绝' : '禁用'}
                    </button>
                  </div>
                </div>

                {resetId === u.id && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line/70 pt-3">
                    <label className="min-w-56 flex-1">
                      <span className="label">新密码（至少 8 位，含字母和数字）</span>
                      <input
                        type="password"
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        className="input"
                        autoComplete="new-password"
                        placeholder="输入新密码"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy || resetPassword.length < 8}
                      onClick={() => void action(u, { action: 'reset_password', password: resetPassword }, `已重置 ${u.username} 的密码`)}
                      className="btn btn-sm btn-primary"
                    >
                      {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <KeyRound size={13} />} 确认重置
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResetId(null)}>
                      取消
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
