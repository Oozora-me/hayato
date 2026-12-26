'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, LoaderCircle, ShieldCheck, TriangleAlert, UserPlus } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { safeNextPath } from '@/lib/safe-next';

interface CaptchaData {
  id: string;
  svg: string;
}

interface SpaceOption {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
}

interface AuthFormProps {
  mode: 'login' | 'register';
  next?: string;
  spaces?: SpaceOption[];
}

export function AuthForm({ mode, next, spaces = [] }: AuthFormProps) {
  const isRegister = mode === 'register';
  const nextPath = safeNextPath(next, isRegister ? '/me' : '/');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [spaceId, setSpaceId] = useState<string>(spaces.length === 1 ? String(spaces[0]!.id) : String(spaces[0]?.id ?? ''));
  const [captcha, setCaptcha] = useState<CaptchaData | null>(null);
  const [captchaRequired, setCaptchaRequired] = useState(isRegister);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCaptcha = useCallback(async () => {
    setLoadingCaptcha(true);
    try {
      const res = await fetch('/api/auth/captcha', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as Partial<CaptchaData> & { error?: string };
      if (!res.ok || !json.id || !json.svg) throw new Error(json.error ?? '验证码加载失败');
      setCaptcha({ id: json.id, svg: json.svg });
      setCaptchaAnswer('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码加载失败');
    } finally {
      setLoadingCaptcha(false);
    }
  }, []);

  useEffect(() => {
    if (isRegister) void refreshCaptcha();
  }, [isRegister, refreshCaptcha]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (isRegister) {
      if (!username.trim()) return setError('请填写用户名');
      if (!phone.trim()) return setError('请填写手机号');
      if (!password) return setError('请填写密码');
      if (password !== confirm) return setError('两次输入的密码不一致');
      if (spaces.length > 0 && !spaceId) return setError('请选择要加入的主空间');
      if (!captcha || !captchaAnswer.trim()) return setError('请填写图形验证码');
    } else {
      if (!identifier.trim()) return setError('请输入用户名或手机号');
      if (!password) return setError('请输入密码');
      if (captchaRequired && (!captcha || !captchaAnswer.trim())) return setError('请填写图形验证码');
    }
    setBusy(true);
    try {
      const payload = isRegister
        ? {
            username,
            phone,
            password,
            displayName: displayName.trim() || undefined,
            spaceId: spaceId ? Number(spaceId) : null,
            captchaId: captcha?.id,
            captchaAnswer,
          }
        : {
            identifier,
            password,
            ...(captchaRequired ? { captchaId: captcha?.id, captchaAnswer } : {}),
          };
      const res = await fetch(`/api/auth/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; captchaRequired?: boolean };
      if (!res.ok || !json.ok) {
        const needCaptcha = Boolean(json.captchaRequired) || isRegister;
        if (needCaptcha && !captchaRequired) {
          setCaptchaRequired(true);
          void refreshCaptcha();
        } else if (needCaptcha) {
          void refreshCaptcha();
        }
        setError(json.error ?? (isRegister ? '注册失败' : '登录失败'));
        setBusy(false);
        return;
      }
      window.location.assign(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : '请求失败');
      setBusy(false);
    }
  };

  const switchHref = isRegister
    ? `/login${next ? `?next=${encodeURIComponent(next)}` : ''}`
    : `/register${next ? `?next=${encodeURIComponent(next)}` : ''}`;

  return (
    <div className="container-page flex min-h-[62vh] items-center justify-center py-10 lg:py-14">
      <div className="card w-full max-w-md p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            {isRegister ? <UserPlus size={19} /> : <KeyRound size={19} />}
          </span>
          <div>
            <h1 className="font-display text-[24px] font-bold tracking-tight text-ink">{isRegister ? '注册账号' : '登录'}</h1>
            <p className="text-[12.5px] text-muted">
              {isRegister ? '注册后需管理员审核，通过后自动创建个人牌集' : '登录后管理个人牌集、上传牌局与空间权限'}
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-3">
          {isRegister ? (
            <>
              <label className="block">
                <span className="label">用户名</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoFocus
                  maxLength={20}
                  className="input"
                  placeholder="2-20 位字母、数字、下划线或中文"
                />
              </label>
              <label className="block">
                <span className="label">手机号</span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={11}
                  className="input"
                  placeholder="11 位手机号（用于唯一标识与联系管理员）"
                />
              </label>
              <label className="block">
                <span className="label">显示名称（可选）</span>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="nickname"
                  maxLength={30}
                  className="input"
                  placeholder="留空则使用用户名"
                />
              </label>
              {spaces.length > 0 && (
                <div>
                  <label className="block">
                    <span className="label">加入主空间</span>
                    {spaces.length === 1 ? (
                      <div className="input flex items-center justify-between gap-2 text-ink-2">
                        <span>{spaces[0]!.title}</span>
                        <span className="text-[11.5px] text-muted">{spaces[0]!.subtitle}</span>
                      </div>
                    ) : (
                      <SelectField
                        wrapperClassName="block w-full"
                        className="input w-full pr-9"
                        value={spaceId}
                        onChange={(e) => setSpaceId(e.target.value)}
                        title="选择要加入的主空间"
                      >
                        <option value="">请选择主空间</option>
                        {spaces.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.title}
                          </option>
                        ))}
                      </SelectField>
                    )}
                  </label>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted">没有找到所需空间？请联系系统管理员开放或邀请加入。</p>
                </div>
              )}
            </>
          ) : (
            <label className="block">
              <span className="label">用户名或手机号</span>
              <input
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                autoFocus
                className="input"
                placeholder="请输入用户名或手机号"
              />
            </label>
          )}

          <label className="block">
            <span className="label">密码</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              className="input"
              placeholder={isRegister ? '至少 8 位，需包含字母和数字' : '请输入密码'}
            />
          </label>

          {isRegister && (
            <label className="block">
              <span className="label">确认密码</span>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="input"
                placeholder="再次输入密码"
              />
            </label>
          )}

          {captchaRequired && (
            <div>
              <span className="label flex items-center gap-1.5">
                <ShieldCheck size={13} /> 图形验证码
              </span>
              <div className="flex items-center gap-2">
                <input
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value)}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={3}
                  className="input min-w-0 flex-1"
                  placeholder="计算结果"
                  aria-label="图形验证码答案"
                />
                <button
                  type="button"
                  onClick={() => void refreshCaptcha()}
                  disabled={loadingCaptcha}
                  className="auth-captcha flex h-[42px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-2/40 px-1"
                  title="看不清？点击刷新验证码"
                  aria-label="刷新图形验证码"
                >
                  {loadingCaptcha || !captcha ? (
                    <LoaderCircle size={16} className="animate-spin-slow text-muted" />
                  ) : (
                    <span className="block h-[42px] w-[132px] [&>svg]:block [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: captcha.svg }} />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[11.5px] text-muted">请计算图中算式的结果（点击右侧图片可刷新）</p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-1.5 rounded-xl border border-danger/30 bg-danger-soft/60 px-3 py-2 text-[12.5px] leading-relaxed text-danger">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            {busy ? <LoaderCircle size={15} className="animate-spin-slow" /> : isRegister ? <UserPlus size={15} /> : <KeyRound size={15} />}
            {busy ? (isRegister ? '正在注册…' : '正在登录…') : isRegister ? '注册并进入' : '登录'}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
          <span>
            {isRegister ? '已经有账号了？' : '还没有账号？'}
            <Link href={switchHref} className="link-quiet ml-1 font-medium">
              {isRegister ? '去登录' : '注册新账号'}
            </Link>
          </span>
          {!isRegister && <span className="text-[11.5px] text-muted/90">忘记密码请联系管理员重置</span>}
        </div>
        {isRegister && (
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted/90">
            注册后立即加入所选主空间，但账号需管理员审核通过后才能上传与修改；审核通过时会自动创建属于你的个人牌集。
          </p>
        )}
      </div>
    </div>
  );
}
