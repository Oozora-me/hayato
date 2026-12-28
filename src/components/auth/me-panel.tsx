'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  ArrowRight,
  CloudUpload,
  Crown,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  Layers,
  LoaderCircle,
  LogOut,
  Save,
  ShieldCheck,
  TriangleAlert,
  UserRound,
} from 'lucide-react';

export interface MeUser {
  id: number;
  username: string;
  displayName: string;
  role: 'user' | 'admin';
  status: 'pending' | 'active' | 'disabled';
  tier: 'normal' | 'vip';
  isFounder: boolean;
  phoneMasked: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface MeMembership {
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  role: 'owner' | 'editor' | 'viewer';
  isPrimary: boolean;
  personalCollectionId: number | null;
  personalCollectionSlug: string | null;
}

export interface MePersonalCollection {
  id: number;
  slug: string;
  title: string;
  isPublic: boolean;
  spaceTitle: string;
  boardCount: number;
}

const ROLE_LABEL: Record<string, string> = {
  owner: '所有者',
  editor: '编辑者',
  viewer: '成员（只读）',
};

function fmtTime(raw: string | null): string {
  if (!raw) return '—';
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 16);
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

function PersonalCollectionCard({ item }: { item: MePersonalCollection }) {
  const router = useRouter();
  const [title, setTitle] = useState(item.title);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const patch = async (payload: { title?: string; isPublic?: boolean }) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/me/collections/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '保存失败');
      setMsg(payload.isPublic === undefined ? '标题已保存' : payload.isPublic ? '已设为公开' : '已设为私密（仅自己与管理员可见）');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/events/${item.slug}`} className="truncate font-display text-[18px] font-bold text-ink hover:text-primary">
              {item.title}
            </Link>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${item.isPublic ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-muted'}`}>
              {item.isPublic ? '公开' : '私密'}
            </span>
          </div>
          <div className="mt-1 text-[12px] text-muted">
            {item.spaceTitle} · {item.boardCount} 条牌局 · 个人牌集
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/events/${item.slug}`} className="btn btn-sm btn-surface">
            <FolderOpen size={13} /> 查看牌集
          </Link>
          <Link href="/library" className="btn btn-sm btn-surface">
            <CloudUpload size={13} /> 上传牌局
          </Link>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line/70 pt-3">
        <label className="min-w-48 flex-1">
          <span className="label">牌集名称</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} className="input" placeholder="个人牌集名称" />
        </label>
        <button type="button" onClick={() => void patch({ title: title.trim() })} disabled={busy || !title.trim() || title.trim() === item.title} className="btn btn-sm btn-primary">
          {busy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Save size={13} />} 保存名称
        </button>
        <button
          type="button"
          onClick={() => void patch({ isPublic: !item.isPublic })}
          disabled={busy}
          className="btn btn-sm btn-surface"
          title={item.isPublic ? '切换为私密：仅本人与站点管理员可见' : '切换为公开：所有人可见'}
        >
          {item.isPublic ? <EyeOff size={13} /> : <Eye size={13} />}
          {item.isPublic ? '设为私密' : '设为公开'}
        </button>
      </div>
      {error && (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-danger">
          <TriangleAlert size={13} /> {error}
        </div>
      )}
      {msg && <div className="mt-2 text-[12px] text-success">{msg}</div>}
    </div>
  );
}

export function MePanel({
  user,
  memberships,
  personalCollections,
}: {
  user: MeUser;
  memberships: MeMembership[];
  personalCollections: MePersonalCollection[];
}) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const initial = (user.displayName || user.username || '?').slice(0, 1).toUpperCase();
  const pending = user.status === 'pending';

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileError(null);
    setProfileMsg(null);
    try {
      const res = await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '保存失败');
      setProfileMsg('显示名称已更新');
      router.refresh();
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setProfileBusy(false);
    }
  };

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdBusy) return;
    setPwdBusy(true);
    setPwdError(null);
    setPwdMsg(null);
    try {
      const res = await fetch('/api/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '修改失败');
      setCurrentPassword('');
      setNewPassword('');
      setPwdMsg('密码已修改；其他设备上的登录会话已失效');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setPwdBusy(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.assign('/');
    }
  };

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">个人中心</div>
          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary font-display text-[22px] font-bold text-primary-ink">{initial}</span>
            <div>
              <h1 className="font-display text-[30px] font-bold leading-tight tracking-tight text-ink">{user.displayName}</h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                <span>@{user.username}</span>
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-2">
                  {user.role === 'admin' ? '站点管理员' : user.tier === 'vip' ? '充值用户' : '普通用户'}
                </span>
                {user.isFounder && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">创始版用户</span>}
                {user.tier === 'vip' && !user.isFounder && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold"
                    data-vip-badge
                  >
                    <Crown size={11} /> 充值用户
                  </span>
                )}
                {pending && <span className="rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold">待审核</span>}
                {user.phoneMasked && <span>手机 {user.phoneMasked}</span>}
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'admin' && (
            <Link href="/admin" className="btn btn-sm btn-primary">
              <ShieldCheck size={14} /> 管理后台 <ArrowRight size={13} />
            </Link>
          )}
          <button type="button" onClick={() => void logout()} className="btn btn-sm btn-surface">
            <LogOut size={14} /> 退出登录
          </button>
        </div>
      </div>

      {pending && (
        <div className="animate-pop mt-6 flex items-start gap-2.5 rounded-2xl border border-gold/40 bg-gold-soft/50 px-4 py-3.5 text-[13px] leading-relaxed text-ink-2">
          <ShieldCheck size={17} className="mt-0.5 shrink-0 text-gold" />
          <div>
            <strong className="font-semibold text-ink">账号待审核</strong>：当前仅可浏览网站内容。管理员审核通过后，即可修改资料、上传牌局并管理个人牌集；通过时系统会自动在你的主空间创建个人牌集。
          </div>
        </div>
      )}

      <div className="mt-7 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-5">
          {/* 个人牌集 */}
          <section>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[21px] font-bold tracking-tight text-ink">我的个人牌集</h2>
              {!pending && (
                <Link href="/library" className="link-quiet inline-flex items-center gap-1 text-[12.5px] font-medium">
                  <CloudUpload size={13} /> 去本地牌库上传
                </Link>
              )}
            </div>
            {personalCollections.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] leading-relaxed text-muted">
                {pending
                  ? '账号审核通过后，系统会自动在你的主空间创建一个个人牌集，审核期间暂不创建。'
                  : '还没有个人牌集。加入允许成员上传的空间后，系统会自动创建一个属于你的牌集。'}
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {personalCollections.map((c) => (
                  <PersonalCollectionCard key={c.id} item={c} />
                ))}
              </div>
            )}
          </section>

          {/* 我的空间 */}
          <section>
            <h2 className="font-display text-[21px] font-bold tracking-tight text-ink">我加入的空间</h2>
            {memberships.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
                还没有加入任何空间，请联系管理员为你分配空间权限。
              </div>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {memberships.map((m) => (
                  <li key={m.spaceId} className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/spaces/${m.spaceSlug}`} className="inline-flex items-center gap-1.5 font-semibold text-ink hover:text-primary">
                          <Layers size={14} className="text-primary" /> {m.spaceTitle}
                        </Link>
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-2">{ROLE_LABEL[m.role] ?? m.role}</span>
                        {m.isPrimary && <span className="rounded-full bg-gold-soft/70 px-2 py-0.5 text-[11px] font-medium text-gold">主空间</span>}
                      </div>
                      {m.personalCollectionSlug && (
                        <div className="mt-1 text-[12px] text-muted">
                          个人牌集：
                          <Link href={`/events/${m.personalCollectionSlug}`} className="link-quiet ml-0.5">
                            查看牌集
                          </Link>
                        </div>
                      )}
                    </div>
                    <Link href={`/spaces/${m.spaceSlug}`} className="btn btn-sm btn-surface">
                      进入空间 <ArrowRight size={13} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-5">
          {pending ? (
            <section className="card p-5">
              <h2 className="flex items-center gap-2 font-display text-[19px] font-bold tracking-tight text-ink">
                <ShieldCheck size={17} className="text-gold" /> 等待管理员审核
              </h2>
              <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
                你的账号已注册成功并加入主空间，目前处于<strong className="text-ink">只读浏览</strong>状态。管理员审核通过后会自动创建个人牌集并开放上传 / 修改资料等写操作。
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line/70 pt-3 text-[12px]">
                <div>
                  <dt className="text-muted">用户名</dt>
                  <dd className="mt-0.5 font-medium text-ink-2">{user.username}</dd>
                </div>
                <div>
                  <dt className="text-muted">手机号</dt>
                  <dd className="mt-0.5 font-medium text-ink-2">{user.phoneMasked || '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted">注册时间</dt>
                  <dd className="mt-0.5 font-medium text-ink-2 tnum">{fmtTime(user.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-muted">账号状态</dt>
                  <dd className="mt-0.5 font-medium text-gold">待审核</dd>
                </div>
              </dl>
            </section>
          ) : (
            <>
          {/* 账号资料 */}
          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-display text-[19px] font-bold tracking-tight text-ink">
              <UserRound size={17} className="text-primary" /> 账号资料
            </h2>
            <form onSubmit={saveProfile} className="mt-4 space-y-3">
              <label className="block">
                <span className="label">显示名称</span>
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={30} className="input" />
              </label>
              {profileError && (
                <div className="flex items-center gap-1.5 text-[12.5px] text-danger">
                  <TriangleAlert size={14} /> {profileError}
                </div>
              )}
              {profileMsg && <div className="text-[12.5px] text-success">{profileMsg}</div>}
              <button type="submit" disabled={profileBusy || !displayName.trim() || displayName.trim() === user.displayName} className="btn btn-sm btn-primary">
                {profileBusy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <Save size={13} />} 保存资料
              </button>
            </form>
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line/70 pt-3 text-[12px]">
              <div>
                <dt className="text-muted">用户名</dt>
                <dd className="mt-0.5 font-medium text-ink-2">{user.username}</dd>
              </div>
              <div>
                <dt className="text-muted">手机号</dt>
                <dd className="mt-0.5 font-medium text-ink-2">{user.phoneMasked || '—'}</dd>
              </div>
              <div>
                <dt className="text-muted">注册时间</dt>
                <dd className="mt-0.5 font-medium text-ink-2 tnum">{fmtTime(user.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-muted">最近登录</dt>
                <dd className="mt-0.5 font-medium text-ink-2 tnum">{fmtTime(user.lastLoginAt)}</dd>
              </div>
              <div>
                <dt className="text-muted">账号等级</dt>
                <dd className="mt-0.5 font-medium text-ink-2">
                  {user.role === 'admin' ? (
                    '管理员'
                  ) : user.tier === 'vip' ? (
                    <span className="inline-flex items-center gap-1">
                      <Crown size={12} className="text-gold" /> 充值用户
                    </span>
                  ) : (
                    '普通注册用户'
                  )}
                  {user.isFounder ? ' · 创始版' : ''}
                </dd>
              </div>
            </dl>
          </section>

          {/* 修改密码 */}
          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-display text-[19px] font-bold tracking-tight text-ink">
              <KeyRound size={17} className="text-primary" /> 修改密码
            </h2>
            <form onSubmit={savePassword} className="mt-4 space-y-3">
              <label className="block">
                <span className="label">当前密码</span>
                <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" className="input" />
              </label>
              <label className="block">
                <span className="label">新密码</span>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  className="input"
                  placeholder="至少 8 位，需包含字母和数字"
                />
              </label>
              {pwdError && (
                <div className="flex items-center gap-1.5 text-[12.5px] text-danger">
                  <TriangleAlert size={14} /> {pwdError}
                </div>
              )}
              {pwdMsg && <div className="text-[12.5px] text-success">{pwdMsg}</div>}
              <button type="submit" disabled={pwdBusy || !currentPassword || !newPassword} className="btn btn-sm btn-primary">
                {pwdBusy ? <LoaderCircle size={13} className="animate-spin-slow" /> : <KeyRound size={13} />} 修改密码
              </button>
            </form>
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted">修改密码后，其他设备上的登录会话会自动失效。如忘记密码，可联系站点管理员在后台重置。</p>
          </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
