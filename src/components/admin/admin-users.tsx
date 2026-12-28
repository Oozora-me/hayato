'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Crown,
  KeyRound,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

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
  phone: string | null;
  phoneMasked: string;
  displayName: string;
  role: 'user' | 'admin';
  status: 'pending' | 'active' | 'disabled';
  tier: 'normal' | 'vip';
  isFounder: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  isBuiltinAdmin: boolean;
  memberships: AdminMembership[];
}

interface UserActionPayload {
  action: string;
  password?: string;
  role?: 'user' | 'admin';
  spaceId?: number;
  tier?: 'normal' | 'vip';
  founder?: boolean;
  phone?: string;
}

const ROLE_LABEL: Record<string, string> = { owner: '所有者', editor: '编辑者', viewer: '只读成员' };

function fmtTime(raw: string | null): string {
  if (!raw) return '—';
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

function StatusBadge({ status }: { status: AdminUserRow['status'] }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        status === 'active' ? 'bg-success-soft text-success' : status === 'pending' ? 'bg-gold-soft text-gold' : 'bg-danger-soft text-danger'
      }`}
    >
      {status === 'active' ? '正常' : status === 'pending' ? '待审核' : '已禁用'}
    </span>
  );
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
  const [tierFilter, setTierFilter] = useState<'all' | 'normal' | 'vip' | 'founder'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');

  const editingUser = useMemo(() => users.find((u) => u.id === editingId) ?? null, [users, editingId]);
  useBodyScrollLock(editingUser !== null);

  const closeEdit = () => {
    if (busyId !== null) return;
    setEditingId(null);
    setResetPassword('');
    setPhoneDraft('');
    setError(null);
  };

  useEffect(() => {
    if (!editingUser) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busyId === null) closeEdit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingUser, busyId]);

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
      if (tierFilter === 'normal' && (u.tier !== 'normal' || u.isFounder)) return false;
      if (tierFilter === 'vip' && u.tier !== 'vip') return false;
      if (tierFilter === 'founder' && !u.isFounder) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.phoneMasked.includes(q) ||
        u.memberships.some((m) => m.spaceTitle.toLowerCase().includes(q))
      );
    });
  }, [bySpace, query, statusFilter, tierFilter]);

  const counts = useMemo(
    () => ({
      all: bySpace.length,
      pending: bySpace.filter((u) => u.status === 'pending').length,
      active: bySpace.filter((u) => u.status === 'active').length,
      disabled: bySpace.filter((u) => u.status === 'disabled').length,
    }),
    [bySpace],
  );

  const action = async (user: AdminUserRow, payload: UserActionPayload, okText: string) => {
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
      if (payload.action === 'reset_password') setResetPassword('');
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyId(null);
    }
  };

  const removeUser = async (user: AdminUserRow) => {
    if (busyId !== null) return;
    if (!window.confirm(`确定删除用户「${user.displayName}」（@${user.username}）吗？账号、登录会话与空的个人牌集会一并删除，且无法恢复。`)) return;
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      setEditingId(null);
      setResetPassword('');
      setPhoneDraft('');
      setNotice(`已删除用户 ${user.username}`);
      await load();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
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
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">
            用户类型
            <SelectField
              wrapperClassName="inline-flex items-center"
              className="h-8 rounded-lg border border-line bg-surface pl-2.5 pr-7 text-[12px] text-ink focus:border-gold focus:outline-none"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
              aria-label="按用户类型筛选"
              title="按用户类型筛选"
            >
              <option value="all">全部类型</option>
              <option value="normal">普通用户</option>
              <option value="vip">充值用户</option>
              <option value="founder">创始版用户</option>
            </SelectField>
          </label>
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
      </div>

      <p className="text-[12px] leading-relaxed text-muted">
        新注册用户默认进入「待审核」，审核通过前仅可浏览、不能上传或修改资料；审核通过后自动在其主空间创建个人牌集。
        点击用户卡片右侧「编辑」可在弹窗中调整等级、创始版、角色、主空间、手机号、账号状态与重置密码，也可删除用户；空间角色与成员分配在「空间管理」中维护。
      </p>

      {error && !editingUser && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && !editingUser && (
        <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">{notice}</div>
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
            const initial = (u.displayName || u.username).slice(0, 1).toUpperCase();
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
                        {u.tier === 'vip' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-medium text-gold" title="充值用户：可使用 DeepSeek 模型与更高每日额度">
                            <Crown size={11} /> 充值用户
                          </span>
                        )}
                        {u.isFounder && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary" title="创始版用户：展示创始版徽章，享有充值用户同等级权益">
                            <Sparkles size={11} /> 创始版
                          </span>
                        )}
                        {u.isBuiltinAdmin && (
                          <span className="rounded-full bg-gold-soft/70 px-2 py-0.5 text-[11px] font-medium text-gold" title="首次启动自动创建的内置管理员，不可禁用或降级">
                            内置
                          </span>
                        )}
                        <StatusBadge status={u.status} />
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
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(u.id);
                      setResetPassword('');
                      setPhoneDraft(u.phone ?? '');
                      setError(null);
                      setNotice(null);
                    }}
                    className="btn btn-sm btn-surface shrink-0"
                    title="编辑用户等级、创始版、角色、主空间、状态与密码"
                    data-admin-user-edit
                  >
                    <Pencil size={13} /> 编辑
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editingUser && (
        <div
          className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/55 p-4 py-8 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-editor-title"
          data-admin-user-modal
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEdit();
          }}
        >
          <div className="animate-pop my-auto flex max-h-[calc(100dvh-4rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <div className="eyebrow">用户管理</div>
                <h2 id="user-editor-title" className="mt-1 flex flex-wrap items-center gap-2 font-display text-[21px] font-bold tracking-tight text-ink">
                  <span className="truncate">{editingUser.displayName || editingUser.username}</span>
                  <span className="text-[13px] font-normal text-muted">@{editingUser.username}</span>
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={editingUser.status} />
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                    {editingUser.role === 'admin' ? '站点管理员' : '普通用户'}
                  </span>
                  {editingUser.tier === 'vip' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-medium text-gold">
                      <Crown size={11} /> 充值用户
                    </span>
                  )}
                  {editingUser.isFounder && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
                      <Sparkles size={11} /> 创始版
                    </span>
                  )}
                  {editingUser.isBuiltinAdmin && (
                    <span className="rounded-full bg-gold-soft/70 px-2 py-0.5 text-[11px] font-medium text-gold">内置管理员</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={closeEdit}
                disabled={busyId !== null}
                className="btn-icon h-8 w-8 shrink-0"
                aria-label="关闭用户编辑弹窗"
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
              {notice && <div className="rounded-xl border border-success/30 bg-success-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">{notice}</div>}

              <section>
                <h3 className="text-[13px] font-semibold text-ink">用户类型与身份</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">充值用户享有更高 AI 每日额度并可使用 DeepSeek 模型；创始版用户展示徽章并享有充值用户同等级权益。</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (editingUser.tier === 'normal') return;
                      if (!window.confirm(`确定取消「${editingUser.displayName}」的充值用户身份吗？`)) return;
                      void action(editingUser, { action: 'set_tier', tier: 'normal' }, `已取消 ${editingUser.username} 的充值用户身份`);
                    }}
                    disabled={busyId !== null || editingUser.tier === 'normal'}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      editingUser.tier === 'normal'
                        ? 'border-primary/40 bg-primary-soft/50'
                        : 'border-line bg-surface-2/40 hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-60'
                    }`}
                  >
                    <span className="block text-[13px] font-medium text-ink">普通用户</span>
                    <span className="mt-0.5 block text-[11.5px] text-muted">默认额度；未开放时仅可使用智谱 GLM</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (editingUser.tier === 'vip') return;
                      if (!window.confirm(`确定将「${editingUser.displayName}」设为充值用户吗？`)) return;
                      void action(editingUser, { action: 'set_tier', tier: 'vip' }, `已将 ${editingUser.username} 设为充值用户`);
                    }}
                    disabled={busyId !== null || editingUser.tier === 'vip'}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      editingUser.tier === 'vip'
                        ? 'border-gold/50 bg-gold-soft/50'
                        : 'border-line bg-surface-2/40 hover:border-gold/50 disabled:cursor-not-allowed disabled:opacity-60'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                      <Crown size={13} className="text-gold" /> 充值用户
                    </span>
                    <span className="mt-0.5 block text-[11.5px] text-muted">更高 AI 额度，可使用 DeepSeek 模型</span>
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !editingUser.isFounder;
                      if (!window.confirm(next ? `确定将「${editingUser.displayName}」设为创始版用户吗？` : `确定取消「${editingUser.displayName}」的创始版标识吗？`)) return;
                      void action(editingUser, { action: 'set_founder', founder: next }, next ? `已将 ${editingUser.username} 设为创始版用户` : `已取消 ${editingUser.username} 的创始版标识`);
                    }}
                    disabled={busyId !== null}
                    className={`btn btn-sm ${editingUser.isFounder ? 'btn-surface text-primary' : 'btn-surface'}`}
                  >
                    {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Sparkles size={13} />}
                    {editingUser.isFounder ? '取消创始版' : '设为创始版'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!window.confirm(`确定将「${editingUser.displayName}」设为${editingUser.role === 'admin' ? '普通用户' : '站点管理员'}吗？`)) return;
                      void action(editingUser, { action: 'set_role', role: editingUser.role === 'admin' ? 'user' : 'admin' }, `已更新 ${editingUser.username} 的角色`);
                    }}
                    disabled={busyId !== null || editingUser.isBuiltinAdmin}
                    className="btn btn-sm btn-surface"
                    title={editingUser.isBuiltinAdmin ? '内置管理员账号不可降级为普通用户' : editingUser.role === 'admin' ? '取消站点管理员身份' : '授予站点管理员身份（可进入管理后台）'}
                  >
                    <ShieldCheck size={13} />
                    {editingUser.role === 'admin' ? '设为普通用户' : '设为管理员'}
                  </button>
                </div>
              </section>

              <section className="border-t border-line/70 pt-4">
                <h3 className="text-[13px] font-semibold text-ink">主空间与所属空间</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                  {spaces.length > 0 ? (
                    <>
                      <span>主空间</span>
                      <SelectField
                        wrapperClassName="inline-flex items-center"
                        className="h-8 max-w-64 rounded-lg border border-line bg-surface pl-2.5 pr-7 text-[12px] text-ink focus:border-gold focus:outline-none disabled:cursor-not-allowed disabled:opacity-55"
                        value={(() => {
                          const pid = editingUser.memberships.find((m) => m.isPrimary)?.spaceId ?? editingUser.memberships[0]?.spaceId ?? null;
                          return pid === null ? '' : String(pid);
                        })()}
                        onChange={(e) => {
                          const nextId = Number(e.target.value);
                          const pid = editingUser.memberships.find((m) => m.isPrimary)?.spaceId ?? editingUser.memberships[0]?.spaceId ?? null;
                          if (!nextId || nextId === pid) return;
                          const nextSpace = spaces.find((sp) => sp.id === nextId);
                          const joined = editingUser.memberships.some((m) => m.spaceId === nextId);
                          void action(
                            editingUser,
                            { action: 'set_primary_space', spaceId: nextId },
                            joined
                              ? `已将 ${editingUser.displayName} 的主空间改为「${nextSpace?.title ?? ''}」`
                              : `已将 ${editingUser.displayName} 加入「${nextSpace?.title ?? ''}」并设为主空间`,
                          );
                        }}
                        disabled={busyId !== null}
                        aria-label={`更改 ${editingUser.displayName} 的主空间`}
                        title="更改该用户的主空间；选择尚未加入的空间时会自动加入为只读成员"
                      >
                        {(() => {
                          const pid = editingUser.memberships.find((m) => m.isPrimary)?.spaceId ?? editingUser.memberships[0]?.spaceId ?? null;
                          return pid === null ? <option value="">请选择主空间</option> : null;
                        })()}
                        {spaces.map((sp) => {
                          const joined = editingUser.memberships.some((m) => m.spaceId === sp.id);
                          return (
                            <option key={sp.id} value={sp.id}>
                              {sp.title}
                              {joined ? '' : '（未加入，选择后加入）'}
                            </option>
                          );
                        })}
                      </SelectField>
                    </>
                  ) : (
                    <span>暂无可用空间</span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {editingUser.memberships.length === 0 ? (
                    <span className="text-[11.5px] text-muted">未加入任何空间</span>
                  ) : (
                    editingUser.memberships.map((m) => (
                      <span key={`${editingUser.id}-${m.spaceId}`} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                        {m.spaceTitle} · {ROLE_LABEL[m.role] ?? m.role}
                        {m.isPrimary ? '（主）' : ''}
                      </span>
                    ))
                  )}
                </div>
              </section>

              <section className="border-t border-line/70 pt-4">
                <h3 className="text-[13px] font-semibold text-ink">手机号</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">手机号可用于登录，修改后立即生效；需为 11 位大陆手机号，且不能与其他账号重复。</p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="min-w-56 flex-1">
                    <span className="label">手机号</span>
                    <input
                      value={phoneDraft}
                      onChange={(e) => setPhoneDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 11))}
                      className="input tnum"
                      inputMode="numeric"
                      maxLength={11}
                      autoComplete="off"
                      placeholder="11 位手机号"
                      data-admin-user-phone-input
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busyId !== null || !/^1[3-9]\d{9}$/.test(phoneDraft) || phoneDraft === (editingUser.phone ?? '')}
                    onClick={() => {
                      const phone = phoneDraft.trim();
                      if (!window.confirm(`确定将「${editingUser.displayName}」的手机号改为 ${phone} 吗？`)) return;
                      void action(editingUser, { action: 'set_phone', phone }, `已将 ${editingUser.username} 的手机号改为 ${phone}`);
                    }}
                    className="btn btn-sm btn-primary"
                    data-admin-user-phone-save
                  >
                    {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <KeyRound size={13} />} 保存手机号
                  </button>
                </div>
                <div className="mt-1.5 text-[11.5px] text-muted">
                  当前手机号：{editingUser.phoneMasked || '—'}
                </div>
              </section>

              <section className="border-t border-line/70 pt-4">
                <h3 className="text-[13px] font-semibold text-ink">账号状态</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">待审核用户通过后可上传牌局并自动创建个人牌集；禁用后立即失效所有登录会话。内置管理员不可禁用。</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {editingUser.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`确定审核通过用户「${editingUser.displayName}」吗？通过后该用户可上传牌局，并自动创建个人牌集。`)) return;
                        void action(editingUser, { action: 'approve' }, `已审核通过 ${editingUser.username}`);
                      }}
                      disabled={busyId !== null}
                      className="btn btn-sm btn-primary"
                    >
                      {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <UserCheck size={13} />} 审核通过
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const enabling = editingUser.status === 'disabled';
                      const pendingReject = editingUser.status === 'pending';
                      if (!window.confirm(
                        enabling
                          ? `确定启用用户「${editingUser.displayName}」吗？`
                          : pendingReject
                            ? `确定拒绝并禁用待审核用户「${editingUser.displayName}」吗？`
                            : `确定禁用用户「${editingUser.displayName}」吗？禁用后该用户将无法登录与上传。`,
                      )) return;
                      void action(editingUser, { action: enabling ? 'enable' : 'disable' }, enabling ? `已启用 ${editingUser.username}` : `已禁用 ${editingUser.username}`);
                    }}
                    disabled={busyId !== null || editingUser.isBuiltinAdmin}
                    className={`btn btn-sm ${editingUser.status === 'disabled' ? 'btn-primary' : 'btn-surface text-danger'}`}
                    title={editingUser.isBuiltinAdmin ? '内置管理员账号不可禁用' : editingUser.status === 'disabled' ? '恢复账号登录与操作权限' : '禁用账号并立即使其登录会话失效'}
                  >
                    {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : editingUser.status === 'disabled' ? <UserCheck size={13} /> : <UserX size={13} />}
                    {editingUser.status === 'disabled' ? '启用' : editingUser.status === 'pending' ? '拒绝' : '禁用'}
                  </button>
                </div>
                <div className="mt-2 text-[11.5px] text-muted">
                  手机 {editingUser.phoneMasked || '—'} · 注册 {fmtTime(editingUser.createdAt)} · 最近登录 {fmtTime(editingUser.lastLoginAt)}
                </div>
              </section>

              <section className="border-t border-line/70 pt-4">
                <h3 className="text-[13px] font-semibold text-ink">重置密码</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">由管理员设置新密码（至少 8 位，含字母和数字），保存后该用户现有登录会话会立即失效。</p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="min-w-56 flex-1">
                    <span className="label">新密码</span>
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
                    disabled={busyId !== null || resetPassword.length < 8}
                    onClick={() => void action(editingUser, { action: 'reset_password', password: resetPassword }, `已重置 ${editingUser.username} 的密码`)}
                    className="btn btn-sm btn-primary"
                  >
                    {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <KeyRound size={13} />} 确认重置
                  </button>
                </div>
              </section>

              <section className="border-t border-line/70 pt-4">
                <h3 className="text-[13px] font-semibold text-danger">删除用户</h3>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
                  删除后该账号、登录会话、空间成员关系与空的个人牌集会一并移除，无法恢复；内置管理员与当前登录账号不可删除。若个人牌集中还有牌局，需先清空后再删除。
                </p>
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => void removeUser(editingUser)}
                    disabled={busyId !== null || editingUser.isBuiltinAdmin}
                    className="btn btn-sm btn-surface text-danger"
                    title={editingUser.isBuiltinAdmin ? '内置管理员账号不可删除' : '删除该用户，操作不可恢复'}
                    data-admin-user-delete
                  >
                    {busyId === editingUser.id ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Trash2 size={13} />} 删除用户
                  </button>
                </div>
              </section>
            </div>

            <div className="flex shrink-0 items-center justify-end border-t border-line bg-surface px-5 py-3.5 sm:px-6">
              <button type="button" className="btn btn-sm btn-surface" onClick={closeEdit} disabled={busyId !== null}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
