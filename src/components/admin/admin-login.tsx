'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { KeyRound, LoaderCircle, Lock, TriangleAlert } from 'lucide-react';

export function AdminLogin({ defaultPasswordInUse }: { defaultPasswordInUse: boolean }) {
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
            <p className="text-[12.5px] text-muted">登录后可管理牌集、导入 PBN 并编辑牌局</p>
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
