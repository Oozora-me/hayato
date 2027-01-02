'use client';

import { useEffect, useMemo, useState } from 'react';
import { LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { Switch } from '@/components/switch';
import { ToastViewport, useToast } from '@/components/toast';

interface PracticeSettings {
  access: { requireLogin: boolean; allow: 'admins' | 'whitelist' | 'all'; userIds: number[] };
  requireLogin: boolean;
  whitelistUsers: Array<{ id: number; username: string; displayName: string }>;
  engineConfig: Record<string, unknown> | null;
  defaultEngineConfig: Record<string, unknown>;
  llmEnabled: boolean;
}

/**
 * 管理后台 · 练习场配置：访问开关（仅管理员 / 白名单 / 全部）、要求登录、LLM 开关、引擎默认参数概览。
 * 对应需求 D1/D2（练习场入口与白名单灰度）与用户反馈“体系和训练场的开关配置呢”。
 */
export function AdminPractice() {
  const [data, setData] = useState<PracticeSettings | null>(null);
  const [allow, setAllow] = useState<'admins' | 'whitelist' | 'all'>('admins');
  const [requireLogin, setRequireLogin] = useState(false);
  const [llmEnabled, setLlmEnabled] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [users, setUsers] = useState<Array<{ id: number; username: string; displayName: string; status: string }>>([]);
  const [userQuery, setUserQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast, show: showToast, dismiss: dismissToast } = useToast();

  async function load() {
    try {
      const [res, usersRes] = await Promise.all([
        fetch('/api/admin/practice/settings', { cache: 'no-store' }),
        fetch('/api/admin/users', { cache: 'no-store' }),
      ]);
      const json = (await res.json().catch(() => ({}))) as PracticeSettings & { error?: string };
      if (!res.ok) throw new Error(json.error ?? '加载练习场配置失败');
      const usersJson = (await usersRes.json().catch(() => ({}))) as { users?: Array<{ id: number; username: string; displayName: string; status: string }>; error?: string };
      if (!usersRes.ok) throw new Error(usersJson.error ?? '加载用户列表失败');
      setData(json);
      setAllow(json.access?.allow ?? 'admins');
      setRequireLogin(Boolean(json.access?.requireLogin ?? json.requireLogin));
      setLlmEnabled(Boolean(json.llmEnabled));
      setSelectedIds(json.access?.userIds ?? []);
      setUsers(usersJson.users ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => { void load(); }, []);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/practice/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requireLogin, access: { allow, userIds: selectedIds }, llmEnabled }),
      });
      const json = (await res.json().catch(() => ({}))) as PracticeSettings & { error?: string };
      if (!res.ok) throw new Error(json.error ?? '保存练习场配置失败');
      setData(json);
      setSelectedIds(json.access?.userIds ?? selectedIds);
      showToast('练习场配置已保存，立即生效。');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      showToast(message, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => `${u.displayName} ${u.username} ${u.id}`.toLowerCase().includes(q));
  }, [users, userQuery]);

  if (!data && !error) {
    return <div className="mt-6 flex items-center gap-2 text-sm text-ink-2"><LoaderCircle size={15} className="animate-spin-slow" /> 加载练习场配置…</div>;
  }

  return (
    <section className="mt-6 max-w-3xl space-y-4" data-testid="admin-practice">
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><ShieldCheck size={16} /></span>
          <div>
            <h2 className="text-base font-semibold">练习场入口与开关</h2>
            <p className="text-xs text-ink-2">控制谁可以使用练习场；保存后立即影响 /practice 与 /api/practice/*。</p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <label className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">开放范围</span>
              <span className="text-xs text-ink-2">首发默认「仅管理员」；后续可切到白名单灰度或全部用户</span>
            </span>
            <SelectField
              wrapperClassName="relative w-56 shrink-0"
              data-testid="admin-practice-allow"
              className="w-full rounded-lg border border-line bg-surface py-1.5 pl-2 pr-8 text-sm"
              value={allow}
              onChange={(e) => setAllow(e.target.value as 'admins' | 'whitelist' | 'all')}
            >
              <option value="admins">仅管理员（admins）</option>
              <option value="whitelist">白名单用户（whitelist）</option>
              <option value="all">全部用户（all）</option>
            </SelectField>
          </label>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">要求登录</span>
              <span className="text-xs text-ink-2">打开后未登录访客访问练习场会跳转登录页</span>
            </span>
            <Switch checked={requireLogin} onChange={() => setRequireLogin((v) => !v)} label="要求登录" testId="admin-practice-require-login" />
          </div>

          <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="block text-sm font-medium">白名单用户</span>
                <span className="text-xs text-ink-2">只在开放范围选「白名单」时生效。勾选用户即可，不必再填数字 ID。</span>
              </span>
              <span className="text-xs text-ink-3" data-testid="admin-practice-whitelist">已选 {selectedIds.length} 人</span>
            </div>
            <input className="mt-2 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm" value={userQuery} onChange={(e) => setUserQuery(e.target.value)} placeholder="搜索用户名或显示名" />
            <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
              {filteredUsers.map((user) => {
                const checked = selectedIds.includes(user.id);
                return (
                  <label key={user.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-surface">
                    <input
                      type="checkbox"
                      data-testid={`admin-practice-user-${user.id}`}
                      checked={checked}
                      onChange={() => setSelectedIds((ids) => checked ? ids.filter((id) => id !== user.id) : [...ids, user.id])}
                    />
                    <span className="min-w-0 flex-1 truncate">{user.displayName || user.username}</span>
                    <span className="text-[11px] text-ink-3">@{user.username} · #{user.id} · {user.status}</span>
                  </label>
                );
              })}
              {filteredUsers.length === 0 && <div className="px-2 py-2 text-xs text-ink-3">没有匹配的用户</div>}
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">练习场 LLM 开关</span>
              <span className="text-xs text-ink-2">这个开关目前只保存状态，练习场还没有接上大模型。打开后不会发请求，也不会使用截图识别或对话用的 API Key。叫牌仍完全按体系规则决定。</span>
            </span>
            <Switch checked={llmEnabled} onChange={() => setLlmEnabled((v) => !v)} label="练习场 LLM" testId="admin-practice-llm" />
          </div>
        </div>

        {error && <div className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}
        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" className="btn btn-surface btn-sm" onClick={() => void load()} disabled={busy}>重新读取</button>
          <button type="button" data-testid="admin-practice-save" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={busy}>
            {busy ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Save size={14} />} 保存配置
          </button>
        </div>
      </div>

      {data && (
        <div className="rounded-2xl border border-line bg-surface p-4 text-xs text-ink-2">
          <div className="font-medium text-ink">引擎默认参数（只读概览；修改入口为 API/后续调参工具）</div>
          <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-surface-2 p-3 font-mono text-[11px]">{JSON.stringify(data.engineConfig ?? data.defaultEngineConfig, null, 2)}</pre>
        </div>
      )}
      <ToastViewport toast={toast} onDismiss={dismissToast} />
    </section>
  );
}
