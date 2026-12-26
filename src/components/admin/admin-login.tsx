'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { KeyRound, LoaderCircle, Lock, TriangleAlert } from 'lucide-react';

interface SignedInHint {
  username: string;
  displayName: string;
  role: 'user' | 'admin';
}

export function AdminLogin({
  defaultPasswordInUse,
  signedIn = null,
}: {
  defaultPasswordInUse: boolean;
  signedIn?: SignedInHint | null;
}) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('请输入管理员密码');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '登录失败');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
      setBusy(false);
    }
  };

  return (
    <div className="container-page flex min-h-[62vh] items-center justify-center py-12">
      <div className="card w-full max-w-md p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Lock size={19} />
          </span>
          <div>
            <h1 className="font-display text-[24px] font-bold tracking-tight text-ink">管理后台</h1>
            <p className="text-[12.5px] text-muted">登录后可管理内容、用户、空间与站点状态</p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block">
            <span className="label">管理员密码</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              autoComplete="current-password"
              className="input"
              placeholder="请输入管理员密码"
            />
          </label>
          {error && (
            <div className="flex items-center gap-1.5 text-[12.5px] text-danger">
              <TriangleAlert size={14} /> {error}
            </div>
          )}
          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            {busy ? <LoaderCircle size={15} className="animate-spin-slow" /> : <KeyRound size={15} />}
            {busy ? '正在登录…' : '登录'}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
          <span>推荐使用管理员账号登录（内置账号默认 admin）；密码应急登录会以内置管理员身份进入</span>
          <Link href="/login?next=/admin" className="link-quiet font-medium">
            使用账号登录
          </Link>
        </div>

        {signedIn && signedIn.role !== 'admin' && (
          <div className="mt-4 rounded-xl border border-gold/35 bg-gold-soft/50 px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
            当前登录账号 <strong>{signedIn.displayName}</strong>（@{signedIn.username}）不是站点管理员，无法进入管理后台。
            <div className="mt-1.5 flex flex-wrap gap-3">
              <Link href="/me" className="link-quiet font-medium">前往个人中心</Link>
              <Link href="/login?next=/admin" className="link-quiet font-medium">换管理员账号登录</Link>
            </div>
          </div>
        )}

        {defaultPasswordInUse && (
          <div className="mt-5 rounded-xl border border-gold/35 bg-gold-soft/50 px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
            <strong className="text-gold">当前仍在使用默认密码</strong>：
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-ink">bridge-admin</code>。 本地体验可直接用它登录；正式部署时请通过环境变量{' '}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-ink">ADMIN_PASSWORD</code> 修改。
          </div>
        )}
      </div>
    </div>
  );
}
