'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen, Copy, Globe, Layers, Lock, Plus, Search, ShieldCheck, Sparkles, Trash2, X,
} from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { Switch } from '@/components/switch';

export interface SystemCardData {
  id: number;
  slug: string;
  name: string;
  description: string;
  isBuiltin: boolean;
  isPublic: boolean;
  version: number;
  ownerUserId: number | null;
  updatedAt: string;
  stateCount: number;
  ruleCount: number;
  conventionCount: number;
}

interface Props {
  publicSystems: SystemCardData[];
  mySystems: SystemCardData[];
  loggedIn: boolean;
}

type Tab = 'all' | 'builtin' | 'public' | 'mine';

const TAB_LABEL: Record<Tab, string> = {
  all: '全部',
  builtin: '预置体系',
  public: '公开分享',
  mine: '我的体系',
};

export default function SystemsLibrary({ publicSystems, mySystems, loggedIn }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [baseId, setBaseId] = useState<string>(String(publicSystems.find((s) => s.isBuiltin)?.id ?? publicSystems[0]?.id ?? ''));
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const myIds = useMemo(() => new Set(mySystems.map((s) => s.id)), [mySystems]);
  const builtinSystems = useMemo(() => publicSystems.filter((s) => s.isBuiltin), [publicSystems]);
  const sharedSystems = useMemo(() => publicSystems.filter((s) => !s.isBuiltin), [publicSystems]);

  const normalize = (s: string) => s.trim().toLowerCase();
  const matches = (s: SystemCardData) => {
    const q = normalize(query);
    if (!q) return true;
    return normalize(`${s.name} ${s.description}`).includes(q);
  };

  const visibleBuiltin = tab === 'all' || tab === 'builtin' ? builtinSystems.filter(matches) : [];
  const visibleShared = tab === 'all' || tab === 'public' ? sharedSystems.filter(matches) : [];
  const visibleMine = tab === 'mine' || (tab === 'all' && loggedIn) ? mySystems.filter(matches) : [];

  async function apiJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const data = (await res.json().catch(() => ({}))) as T & { error?: string; details?: unknown };
    if (!res.ok) {
      const detail = Array.isArray(data.details) ? `（${String(data.details[0] ?? '')}）` : '';
      throw new Error(`${data.error ?? '操作失败'}${detail}`);
    }
    return data;
  }

  async function copySystem(base: SystemCardData) {
    if (!loggedIn) {
      router.push('/login?next=/systems');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiJson<{ id: number; slug: string }>('/api/systems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseSystemId: base.id, name: `${base.name} 副本` }),
      });
      router.push(`/systems/${created.slug}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function togglePublic(s: SystemCardData) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiJson(`/api/systems/${s.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublic: !s.isPublic }),
      });
      setNotice(`「${s.name}」已设为${!s.isPublic ? '公开' : '私有'}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeSystem(s: SystemCardData) {
    if (typeof window !== 'undefined' && !window.confirm(`确定删除「${s.name}」？删除后不可恢复。`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiJson(`/api/systems/${s.id}`, { method: 'DELETE' });
      setNotice(`已删除「${s.name}」`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function openCreateDialog() {
    if (!loggedIn) {
      router.push('/login?next=/systems');
      return;
    }
    setError(null);
    setNewName('');
    setBaseId(String(publicSystems.find((s) => s.isBuiltin)?.id ?? publicSystems[0]?.id ?? ''));
    setCreateOpen(true);
  }

  async function submitCreate() {
    const base = publicSystems.find((s) => String(s.id) === baseId);
    const name = newName.trim();
    if (!base) {
      setError('请选择来源体系');
      return;
    }
    if (!name) {
      setError('请输入体系名称');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await apiJson<{ id: number; slug: string }>('/api/systems', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseSystemId: base.id, name }),
      });
      setCreateOpen(false);
      router.push(`/systems/${created.slug}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const selectedBase = publicSystems.find((s) => String(s.id) === baseId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between" data-testid="systems-page-header">
        <div className="min-w-0 max-w-2xl">
          <div className="eyebrow flex items-center gap-1.5"><Sparkles size={13} /> 叫牌体系</div>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">体系库</h1>
          <p className="mt-2 text-sm text-ink-2">
            浏览预置与大家公开分享的叫牌体系。登录后可复制预置体系，改名、设公开或私有，再拿到练习场里用。
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-ink-2">
            <span className="rounded-full border border-line bg-surface px-2.5 py-1">{builtinSystems.length} 套预置</span>
            <span className="rounded-full border border-line bg-surface px-2.5 py-1">{sharedSystems.length} 套公开分享</span>
            <span className="rounded-full border border-line bg-surface px-2.5 py-1">{loggedIn ? `${mySystems.length} 套我的体系` : '登录后可创建体系'}</span>
          </div>
        </div>
        <button
          type="button"
          data-testid="systems-create-btn"
          className="btn btn-primary btn-sm min-h-10"
          onClick={openCreateDialog}
          disabled={busy}
        >
          <Plus size={15} /> {loggedIn ? '创建我的体系' : '登录后创建体系'}
        </button>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface p-1">
          {(Object.keys(TAB_LABEL) as Tab[]).map((t) => {
            const count = t === 'all'
              ? builtinSystems.length + sharedSystems.length + (loggedIn ? mySystems.length : 0)
              : t === 'builtin' ? builtinSystems.length : t === 'public' ? sharedSystems.length : mySystems.length;
            return (
              <button
                key={t}
                type="button"
                data-testid={`systems-tab-${t}`}
                onClick={() => setTab(t)}
                className={`rounded-lg px-3 py-1.5 text-sm transition ${tab === t ? 'bg-primary text-white shadow-sm' : 'text-ink-2 hover:bg-surface-2'}`}
              >
                {TAB_LABEL[t]} <span className={`ml-1 text-xs ${tab === t ? 'text-white/75' : 'text-ink-3'}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <div className="relative w-full sm:w-72">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            data-testid="systems-search"
            className="w-full rounded-xl border border-line bg-surface py-1.5 pl-8 pr-8 text-sm"
            placeholder="搜索体系名称或说明"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
              onClick={() => setQuery('')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {query.trim() && (
        <div className="flex items-center gap-2 text-xs text-ink-3">
          <span>搜索「{query.trim()}」：匹配 {visibleBuiltin.length + visibleShared.length + visibleMine.length} 套体系</span>
          <button type="button" className="text-primary hover:underline" onClick={() => setQuery('')}>清空搜索</button>
        </div>
      )}

      {notice && <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700">{notice}</div>}
      {error && !createOpen && <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}

      {tab === 'mine' && !loggedIn && (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm text-ink-2">
          <Lock size={20} className="mx-auto mb-2 text-ink-3" />
          登录后可以复制预置体系，创建并维护自己的叫牌体系。
          <div className="mt-3"><Link href="/login?next=/systems" className="btn btn-primary btn-sm">去登录</Link></div>
        </div>
      )}

      {visibleBuiltin.length > 0 && (
        <SystemSection
          title="预置体系"
          hint="官方维护，只读；管理员可编辑，普通用户可复制后修改"
          icon={<ShieldCheck size={15} />}
        >
          {visibleBuiltin.map((s) => (
            <SystemCard
              key={s.id}
              system={s}
              isMine={false}
              loggedIn={loggedIn}
              busy={busy}
              onCopy={() => copySystem(s)}
            />
          ))}
        </SystemSection>
      )}

      {visibleShared.length > 0 && (
        <SystemSection title="公开分享" hint="用户公开的体系，可查看规则树并复制" icon={<Globe size={15} />}>
          {visibleShared.map((s) => (
            <SystemCard
              key={s.id}
              system={s}
              isMine={myIds.has(s.id)}
              loggedIn={loggedIn}
              busy={busy}
              onCopy={() => copySystem(s)}
              onTogglePublic={() => togglePublic(s)}
              onDelete={() => removeSystem(s)}
            />
          ))}
        </SystemSection>
      )}

      {(visibleMine.length > 0 || (tab === 'all' && loggedIn)) && (
        <SystemSection title="我的体系" hint="复制预置体系后在这里管理：公开 / 私有、编辑、删除" icon={<Layers size={15} />}>
          {visibleMine.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-line bg-surface p-6 text-center text-sm text-ink-2">
              还没有自己的体系。点右上角「创建我的体系」，选择预置模板复制一份就能开始调整。
            </div>
          ) : visibleMine.map((s) => (
            <SystemCard
              key={s.id}
              system={s}
              isMine
              loggedIn={loggedIn}
              busy={busy}
              onCopy={() => copySystem(s)}
              onTogglePublic={() => togglePublic(s)}
              onDelete={() => removeSystem(s)}
            />
          ))}
          {loggedIn && (
            <button
              type="button"
              data-testid="system-create-card"
              onClick={openCreateDialog}
              disabled={busy}
              className="flex min-h-[12rem] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/50 p-4 text-center text-sm text-ink-2 transition hover:border-primary/40 hover:bg-surface hover:text-primary disabled:opacity-50"
            >
              <Plus size={20} />
              <span className="font-medium">新建体系</span>
              <span className="text-xs text-ink-3">从预置或公开体系复制一份</span>
            </button>
          )}
        </SystemSection>
      )}

      {tab !== 'mine' && visibleBuiltin.length === 0 && visibleShared.length === 0 && visibleMine.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-8 text-center text-sm text-ink-2">
          <p>没有匹配「{query}」的体系。</p>
          <button type="button" className="btn btn-surface btn-sm mt-3" onClick={() => setQuery('')}>清空搜索</button>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && setCreateOpen(false)}>
          <div
            role="dialog"
            aria-label="创建体系"
            data-testid="system-create-dialog"
            className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="eyebrow flex items-center gap-1.5"><Plus size={13} /> 创建我的体系</div>
                <h2 className="mt-1 text-lg font-medium">从模板复制一份体系</h2>
                <p className="mt-1 text-xs text-ink-2">会完整复制来源体系的规则树、约定叫开关、命名约束与配置；创建后归属你个人，可改名、设公开/私有并编辑。</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="关闭" onClick={() => setCreateOpen(false)} disabled={busy}>
                <X size={16} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <label className="block text-sm">
                <span className="text-ink-2">来源模板</span>
                <SelectField
                  wrapperClassName="mt-1 block"
                  data-testid="system-create-base"
                  className="w-full rounded-lg border border-line bg-surface-2 py-1.5 pl-2 pr-8 text-sm"
                  value={baseId}
                  onChange={(e) => setBaseId(e.target.value)}
                >
                  {publicSystems.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}{s.isBuiltin ? '（预置）' : ''} · {s.ruleCount} 条规则</option>
                  ))}
                </SelectField>
              </label>
              {selectedBase && (
                <div className="rounded-xl border border-line bg-surface-2 p-3 text-xs text-ink-2">
                  <div className="font-medium text-ink">{selectedBase.name} · v{selectedBase.version}</div>
                  <div className="mt-1">{selectedBase.description || '暂无说明'}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="rounded border border-line bg-surface px-1.5 py-0.5">{selectedBase.stateCount} 个状态</span>
                    <span className="rounded border border-line bg-surface px-1.5 py-0.5">{selectedBase.ruleCount} 条规则</span>
                    <span className="rounded border border-line bg-surface px-1.5 py-0.5">{selectedBase.conventionCount} 项约定叫</span>
                  </div>
                </div>
              )}
              <label className="block text-sm">
                <span className="text-ink-2">新体系名称</span>
                <input
                  data-testid="system-create-name"
                  className="mt-1 w-full rounded-lg border border-line bg-surface-2 px-2 py-1.5"
                  placeholder="例如：我的 2/1 体系"
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void submitCreate(); }}
                />
              </label>
              {error && createOpen && <div className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-surface btn-sm" onClick={() => setCreateOpen(false)} disabled={busy}>取消</button>
              <button
                type="button"
                data-testid="system-create-submit"
                className="btn btn-primary btn-sm"
                onClick={() => void submitCreate()}
                disabled={busy}
              >
                {busy ? '创建中…' : '创建并查看'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SystemSection({ title, hint, icon, children }: { title: string; hint: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</span>
          <h2 className="text-base font-medium">{title}</h2>
        </div>
        <span className="text-xs text-ink-3">{hint}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}

function SystemCard({
  system: s, isMine, loggedIn, busy, onCopy, onTogglePublic, onDelete,
}: {
  system: SystemCardData;
  isMine: boolean;
  loggedIn: boolean;
  busy: boolean;
  onCopy: () => void;
  onTogglePublic?: () => void;
  onDelete?: () => void;
}) {
  const accent = s.isBuiltin
    ? 'from-emerald-500/15 to-teal-500/5 text-emerald-700'
    : s.isPublic
      ? 'from-sky-500/15 to-indigo-500/5 text-sky-700'
      : 'from-amber-500/15 to-orange-500/5 text-amber-700';
  return (
    <article
      data-testid={`system-card-${s.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
    >
      <div className={`flex items-center justify-between bg-gradient-to-r px-4 py-2 ${accent}`}>
        <div className="flex items-center gap-2 text-xs font-medium">
          {s.isBuiltin ? <ShieldCheck size={14} /> : s.isPublic ? <Globe size={14} /> : <Lock size={14} />}
          {s.isBuiltin ? '官方预置' : s.isPublic ? '公开分享' : '私有体系'}
        </div>
        <span className="rounded-full border border-current/20 bg-white/60 px-2 py-0.5 text-[11px] font-medium dark:bg-black/10">v{s.version}</span>
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/systems/${s.slug}`} className="text-base font-semibold leading-snug hover:text-primary">
            {s.name}
          </Link>
          {isMine && !s.isBuiltin && (
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">我的</span>
          )}
        </div>
        <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-[13px] leading-relaxed text-ink-2" title={s.description || '暂无说明'}>
          {s.description || '暂无说明'}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-3">
          <span><span className="font-semibold text-ink">{s.stateCount}</span> 状态</span>
          <span aria-hidden="true">·</span>
          <span><span className="font-semibold text-ink">{s.ruleCount}</span> 规则</span>
          <span aria-hidden="true">·</span>
          <span><span className="font-semibold text-ink">{s.conventionCount}</span> 约定叫</span>
          {!s.isBuiltin && s.updatedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span>更新 {s.updatedAt.slice(0, 10)}</span>
            </>
          )}
        </div>
        <div className="mt-3 flex items-center gap-1.5">
          <Link href={`/systems/${s.slug}`} className="btn btn-primary btn-sm flex-1 justify-center">
            <BookOpen size={14} /> 查看规则树
          </Link>
          <button type="button" className="btn btn-surface btn-sm" onClick={onCopy} disabled={busy} title={loggedIn ? '复制为我的体系' : '登录后复制'}>
            <Copy size={14} /> 复制
          </button>
        </div>
        {isMine && !s.isBuiltin && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/70 pt-2 text-xs">
            <span className="flex items-center gap-1.5 text-ink-2">
              <Switch checked={s.isPublic} onChange={() => onTogglePublic?.()} label="公开到体系库" disabled={busy} />
              <span>公开</span>
            </span>
            <button type="button" className="flex items-center gap-1 text-red-600 hover:underline disabled:opacity-50" onClick={onDelete} disabled={busy}>
              <Trash2 size={12} /> 删除
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
