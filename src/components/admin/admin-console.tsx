'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bot,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderPlus,
  Globe,
  Heart,
  Layers,
  ListChecks,
  LoaderCircle,
  LogOut,
  MessageSquareText,
  Pencil,
  Plus,
  Server,
  SlidersHorizontal,
  Tag,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AdminAi } from './admin-ai';
import { AdminAnalytics } from './admin-analytics';
import { AdminImport } from './admin-import';
import { AdminBoards } from './admin-boards';
import { AdminPractice } from './admin-practice';
import { SelectField } from '@/components/select-field';
import { AdminFeedback } from './admin-feedback';
import { AdminSpaces } from './admin-spaces';
import { AdminSystem } from './admin-system';
import { AdminUsers } from './admin-users';
import { AdminSupporters } from './admin-supporters';
import { AdminTags } from './admin-tags';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';
import type { CollectionDetail, RoundSummary, SpaceSummary, StageSummary } from '@/lib/server/queries';

interface AdminConsoleProps {
  collections: CollectionDetail[];
  spaces: SpaceSummary[];
  seededAt: string | null;
  pendingUserCount: number;
}

type AdminTab = 'collections' | 'import' | 'boards' | 'users' | 'spaces' | 'supporters' | 'ai' | 'practice' | 'tags' | 'system' | 'feedback' | 'analytics';

interface CollectionFormState {
  id: number | null;
  spaceId: number | null;
  title: string;
  slug: string;
  subtitle: string;
  description: string;
  kind: 'event' | 'set' | 'teaching';
  category: string;
  location: string;
  startDate: string;
  endDate: string;
  sourceUrl: string;
  accent: string;
  isPublic: boolean;
  allowUpload: boolean;
}

const EMPTY_FORM: CollectionFormState = {
  id: null,
  spaceId: null,
  title: '',
  slug: '',
  subtitle: '',
  description: '',
  kind: 'event',
  category: '经典赛事',
  location: '',
  startDate: '',
  endDate: '',
  sourceUrl: '',
  accent: 'emerald',
  isPublic: true,
  allowUpload: false,
};

const CATEGORIES = ['经典赛事', '线下牌局', '教学牌例', '个人牌集'];

const ACCENTS = [
  { value: 'emerald', label: '墨绿 Emerald' },
  { value: 'amber', label: '琥珀 Amber' },
  { value: 'blue', label: '深蓝 Blue' },
  { value: 'crimson', label: '绛红 Crimson' },
];

const KINDS = [
  { value: 'event', label: '赛事（event）' },
  { value: 'set', label: '牌集（set）' },
  { value: 'teaching', label: '教学牌例（teaching）' },
];

function formFromCollection(c: CollectionDetail): CollectionFormState {
  return {
    id: c.id,
    spaceId: c.spaceId,
    title: c.title,
    slug: c.slug,
    subtitle: c.subtitle,
    description: c.description,
    kind: c.kind === 'set' || c.kind === 'teaching' ? c.kind : 'event',
    category: c.category || '经典赛事',
    location: c.location,
    startDate: c.startDate,
    endDate: c.endDate,
    sourceUrl: c.sourceUrl,
    accent: c.accent || 'emerald',
    isPublic: c.isPublic,
    allowUpload: c.allowUpload,
  };
}

const TABS: { key: AdminTab; label: string; icon: typeof FolderPlus }[] = [
  { key: 'spaces', label: '空间管理', icon: Layers },
  { key: 'collections', label: '牌集管理', icon: FolderPlus },
  { key: 'boards', label: '牌局管理', icon: ListChecks },
  { key: 'import', label: '导入 PBN', icon: Upload },
  { key: 'users', label: '用户管理', icon: Users },
  { key: 'supporters', label: '打赏墙', icon: Heart },
  { key: 'ai', label: 'AI 与额度', icon: Bot },
  { key: 'practice', label: '练习场配置', icon: SlidersHorizontal },
  { key: 'tags', label: '牌例标签', icon: Tag },
  { key: 'analytics', label: '访问统计', icon: ChartColumn },
  { key: 'feedback', label: '反馈', icon: MessageSquareText },
  { key: 'system', label: '服务器状态', icon: Server },
];

export function AdminConsole({ collections, spaces, seededAt, pendingUserCount }: AdminConsoleProps) {
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>('spaces');
  const [pendingCount, setPendingCount] = useState(pendingUserCount);
  const [form, setForm] = useState<CollectionFormState | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [importCollectionId, setImportCollectionId] = useState<number>(collections[0]?.id ?? 0);
  const [boardsPreset, setBoardsPreset] = useState<number | null>(null);
  const [collectionSpaceFilter, setCollectionSpaceFilter] = useState<number | null>(null);

  useEffect(() => {
    setPendingCount(pendingUserCount);
  }, [pendingUserCount]);

  useBodyScrollLock(form !== null);

  useEffect(() => {
    if (!form) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setForm(null);
        setActionError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [form, busy]);

  const effectiveImportId = collections.some((c) => c.id === importCollectionId)
    ? importCollectionId
    : (collections[0]?.id ?? 0);
  const filteredCollections = collections.filter(
    (c) => collectionSpaceFilter === null || c.spaceId === collectionSpaceFilter,
  );

  const patchForm = (patch: Partial<CollectionFormState>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  const closeForm = () => {
    if (busy) return;
    setForm(null);
    setActionError(null);
  };

  const saveForm = async () => {
    if (!form || busy) return;
    if (!form.title.trim()) {
      setActionError('牌集标题不能为空');
      return;
    }
    setBusy(true);
    setActionError(null);
    const payload = {
      spaceId: form.spaceId,
      title: form.title.trim(),
      slug: form.slug.trim() || undefined,
      subtitle: form.subtitle.trim(),
      description: form.description.trim(),
      kind: form.kind,
      category: form.category.trim(),
      location: form.location.trim(),
      startDate: form.startDate.trim(),
      endDate: form.endDate.trim(),
      sourceUrl: form.sourceUrl.trim(),
      accent: form.accent,
      isPublic: form.isPublic,
      allowUpload: form.allowUpload,
    };
    try {
      const res = form.id
        ? await fetch('/api/admin/collections', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: form.id, patch: payload }),
          })
        : await fetch('/api/admin/collections', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; collection?: { id: number } };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `保存失败（HTTP ${res.status}）`);
      setForm(null);
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const deleteCollection = async (c: CollectionDetail) => {
    if (busy) return;
    if (!window.confirm(`确定删除牌集「${c.title}」吗？\n其中包含 ${c.stageCount} 个阶段、${c.roundCount} 个轮次、${c.boardCount} 条牌局记录，删除后不可恢复。`)) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/collections?id=${c.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      if (form?.id === c.id) setForm(null);
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  const deleteRound = async (round: RoundSummary) => {
    if (busy) return;
    if (!window.confirm(`确定删除轮次「${round.title}」吗？其中 ${round.boardCount} 条牌局记录会一并删除。`)) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/rounds/${round.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  const deleteStage = async (stage: StageSummary) => {
    if (busy) return;
    if (!window.confirm(`确定删除阶段「${stage.title}」吗？其下 ${stage.rounds.length} 个轮次及所有牌局记录会一并删除。`)) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/stages/${stage.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? '删除失败');
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.assign('/admin');
    }
  };

  const seededText = seededAt ? seededAt.slice(0, 19).replace('T', ' ') : null;

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow">管理后台</div>
          <h1 className="mt-2 font-display text-[34px] font-bold leading-tight tracking-tight text-ink sm:text-[40px]">站点管理</h1>
          <p className="mt-2 text-[13.5px] text-muted">
            管理空间、牌集与牌局，批量导入 PBN，维护用户与成员权限，查看访问统计、反馈及服务器状态。
            {seededText && <span className="ml-1.5">数据初始化时间：{seededText}</span>}
          </p>
        </div>
        <button type="button" onClick={() => void logout()} className="btn btn-sm btn-surface">
          <LogOut size={14} /> 退出登录
        </button>
      </div>

      {pendingCount > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold/45 bg-gold-soft/45 px-3.5 py-2.5 text-[12.5px] text-ink">
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
            有 <strong className="tnum">{pendingCount}</strong> 位新注册用户待审核，审核通过后才能上传牌局与修改资料。
          </span>
          <button
            type="button"
            onClick={() => {
              setTab('users');
              setActionError(null);
            }}
            className="btn btn-sm btn-primary"
          >
            去审核
          </button>
        </div>
      )}

      <div className="mt-6 flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1" data-admin-tabs>
        {TABS.map((t) => {
          const active = tab === t.key;
          const showPendingBadge = t.key === 'users' && pendingCount > 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setActionError(null);
              }}
              title={showPendingBadge ? `用户管理（${pendingCount} 位待审核）` : undefined}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13.5px] font-medium transition-colors ${
                active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              }`}
            >
              <t.icon size={15} />
              {t.label}
              {showPendingBadge && (
                <span
                  data-pending-badge
                  aria-hidden="true"
                  className={`tnum inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none ${
                    active ? 'bg-primary-ink text-primary' : 'bg-danger text-white'
                  }`}
                >
                  {pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {actionError && !form && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="shrink-0 text-[12px] underline underline-offset-2">
            关闭
          </button>
        </div>
      )}

      <div className="mt-5">
        {tab === 'collections' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                <span>
                  共 {filteredCollections.length} 个牌集 · 公开 {filteredCollections.filter((c) => c.isPublic).length} 个
                  {collectionSpaceFilter !== null && <span>（全部 {collections.length} 个）</span>}
                </span>
                <SelectField
                  value={collectionSpaceFilter === null ? '' : String(collectionSpaceFilter)}
                  onChange={(e) => setCollectionSpaceFilter(e.target.value ? Number(e.target.value) : null)}
                  wrapperClassName="inline-flex items-center"
                  className="input h-8 min-w-36 pr-9 text-[12.5px]"
                  title="按空间筛选"
                  aria-label="按空间筛选牌集"
                >
                  <option value="">全部空间</option>
                  {spaces.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.title}
                    </option>
                  ))}
                </SelectField>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setForm({ ...EMPTY_FORM, spaceId: collectionSpaceFilter ?? spaces[0]?.id ?? null });
                  setActionError(null);
                }}
              >
                <Plus size={14} /> 新建牌集
              </button>
            </div>

            {collections.length === 0 ? (
              <div className="card flex flex-col items-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
                  <FolderPlus size={20} />
                </span>
                <div className="mt-3 text-[15px] font-semibold text-ink">还没有任何牌集</div>
                <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">
                  新建一个牌集后，就可以往里面导入 PBN 文件，并决定它是否公开在赛事存档中。
                </p>
                <button
                  type="button"
                  className="btn btn-sm btn-primary mt-4"
                  onClick={() => {
                    setForm({ ...EMPTY_FORM, spaceId: spaces[0]?.id ?? null });
                    setActionError(null);
                  }}
                >
                  <Plus size={14} /> 新建第一个牌集
                </button>
              </div>
            ) : filteredCollections.length === 0 ? (
              <div className="card flex flex-col items-center px-6 py-14 text-center" data-collection-space-empty>
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-2 text-muted">
                  <FolderPlus size={20} />
                </span>
                <div className="mt-3 text-[15px] font-semibold text-ink">该空间下暂无牌集</div>
                <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">换一个空间查看，或清除筛选查看全部牌集。</p>
                <button type="button" className="btn btn-sm btn-surface mt-4" onClick={() => setCollectionSpaceFilter(null)}>
                  清除筛选
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCollections.map((c) => {
                  const expanded = expandedId === c.id;
                  const spaceAllowsUpload = spaces.find((sp) => sp.id === c.spaceId)?.allowMemberUpload ?? true;
                  return (
                    <div key={c.id} className="card p-4" data-collection-space={c.spaceId}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-[19px] font-bold tracking-tight text-ink">{c.title}</span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                c.isPublic ? 'bg-primary-soft text-primary' : 'bg-surface-3 text-muted'
                              }`}
                            >
                              {c.isPublic ? <Globe size={11} /> : null}
                              {c.isPublic ? '公开' : '私密'}
                            </span>
                            {c.allowUpload && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  spaceAllowsUpload ? 'bg-gold-soft/70 text-gold' : 'bg-surface-3 text-muted'
                                }`}
                                title={
                                  spaceAllowsUpload
                                    ? '牌集与所在空间均已开启上传'
                                    : '牌集已开启上传，但所在空间未开启「允许上传」，暂不生效'
                                }
                              >
                                <Upload size={10} />
                                {spaceAllowsUpload ? '允许上传' : '允许上传（空间未开启）'}
                              </span>
                            )}
                            <span className="font-mono text-[11.5px] text-muted">/{c.slug}</span>
                          </div>
                          <div className="mt-1 text-[12px] text-muted">
                            {c.spaceTitle ? `${c.spaceTitle} · ` : ''}
                            {c.kind} · {c.stageCount} 个阶段 · {c.roundCount} 个轮次 · {c.boardCount} 条牌局
                            {c.location ? ` · ${c.location}` : ''}
                          </div>
                          {c.subtitle && <div className="mt-1 text-[12.5px] text-ink-2">{c.subtitle}</div>}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link href={`/events/${c.slug}`} target="_blank" className="btn btn-sm btn-surface" title="在新窗口查看牌集页面">
                            <ExternalLink size={13} /> 查看
                          </Link>
                          <button
                            type="button"
                            className="btn btn-sm btn-surface"
                            onClick={() => {
                              setForm(formFromCollection(c));
                              setActionError(null);
                            }}
                          >
                            <Pencil size={13} /> 编辑
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-surface"
                            onClick={() => {
                              setImportCollectionId(c.id);
                              setTab('import');
                            }}
                          >
                            <Upload size={13} /> 导入 PBN
                          </button>
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => void deleteCollection(c)} disabled={busy}>
                            <Trash2 size={13} /> 删除
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setExpandedId(expanded ? null : c.id)}
                            aria-expanded={expanded}
                          >
                            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            {expanded ? '收起结构' : '阶段与轮次'}
                          </button>
                        </div>
                      </div>

                      {expanded && (
                        <div className="mt-4 space-y-3 border-t border-line pt-3.5">
                          {c.stages.length === 0 ? (
                            <p className="text-[12.5px] text-muted">
                              这个牌集还没有阶段。切到「导入 PBN」标签页导入文件时会自动创建阶段与轮次。
                            </p>
                          ) : (
                            c.stages.map((stage) => (
                              <div key={stage.id} className="rounded-xl border border-line bg-surface-2/35 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-[13.5px] font-semibold text-ink">
                                    {stage.title}
                                    <span className="ml-2 text-[11.5px] font-normal text-muted">{stage.rounds.length} 个轮次</span>
                                  </div>
                                  <button
                                    type="button"
                                    className="text-[12px] font-medium text-danger underline-offset-2 hover:underline disabled:opacity-50"
                                    onClick={() => void deleteStage(stage)}
                                    disabled={busy}
                                  >
                                    删除阶段
                                  </button>
                                </div>
                                {stage.description && <div className="mt-0.5 text-[12px] text-muted">{stage.description}</div>}
                                {stage.rounds.length === 0 ? (
                                  <div className="mt-2 text-[12px] text-muted">该阶段暂无轮次。</div>
                                ) : (
                                  <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                                    {stage.rounds.map((round) => (
                                      <li
                                        key={round.id}
                                        className="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface px-2.5 py-2 text-[12.5px]"
                                      >
                                        <div className="min-w-0">
                                          <Link href={`/rounds/${round.id}`} target="_blank" className="block truncate font-medium text-ink hover:text-primary">
                                            {round.title}
                                          </Link>
                                          <div className="truncate text-[11px] text-muted">
                                            {round.boardCount} 条 · {round.subtitle || round.sourceFile || '—'}
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          className="shrink-0 text-[12px] text-danger underline-offset-2 hover:underline disabled:opacity-50"
                                          onClick={() => void deleteRound(round)}
                                          disabled={busy}
                                        >
                                          删除
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {form && (
          <div
            className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/55 p-4 py-8 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="collection-editor-title"
            data-collection-editor
            onClick={(e) => {
              if (e.target === e.currentTarget) closeForm();
            }}
          >
            <div className="animate-pop my-auto flex max-h-[calc(100dvh-4rem)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-float)]">
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <h2 id="collection-editor-title" className="font-display text-[21px] font-bold tracking-tight text-ink">
                    {form.id ? `编辑牌集：${form.title || '未命名'}` : '新建牌集'}
                  </h2>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {form.id ? '修改后立即生效；上传开关需要空间与牌集同时开启且牌集公开。' : '创建后可在牌集管理中继续编辑与导入 PBN。'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  disabled={busy}
                  className="btn-icon h-8 w-8 shrink-0"
                  aria-label="关闭牌集编辑弹窗"
                  title="关闭（Esc）"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
                {actionError && (
                  <div className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
                    <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                    <span className="flex-1">{actionError}</span>
                  </div>
                )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block sm:col-span-2 lg:col-span-1">
            <span className="label">
              标题 <span className="text-danger">*</span>
            </span>
            <input
              value={form.title}
              onChange={(e) => patchForm({ title: e.target.value })}
              placeholder="如：2027 春季俱乐部联赛"
              className="input"
            />
          </label>
          <label className="block">
            <span className="label">URL 标识（slug，可选）</span>
            <input
              value={form.slug}
              onChange={(e) => patchForm({ slug: e.target.value })}
              placeholder="留空自动生成，如 spring-2027"
              className="input font-mono text-[12.5px]"
            />
          </label>
          <label className="block">
            <span className="label">所属空间</span>
            <SelectField
              value={form.spaceId === null ? '' : String(form.spaceId)}
              onChange={(e) => patchForm({ spaceId: e.target.value ? Number(e.target.value) : null })}
              wrapperClassName="block w-full"
              className="input pr-9"
              title="选择所属空间"
            >
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.title}
                </option>
              ))}
            </SelectField>
          </label>
          <label className="block">
            <span className="label">类型</span>
            <SelectField
              value={form.kind}
              onChange={(e) => patchForm({ kind: e.target.value as CollectionFormState['kind'] })}
              wrapperClassName="block w-full"
              className="input pr-9"
              title="选择牌集类型"
            >
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </SelectField>
          </label>
          <label className="block">
            <span className="label">分类（赛事存档筛选用）</span>
            <SelectField
              value={form.category}
              onChange={(e) => patchForm({ category: e.target.value })}
              wrapperClassName="block w-full"
              className="input pr-9"
              title="选择分类"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectField>
          </label>
          <label className="block sm:col-span-2 lg:col-span-1">
            <span className="label">副标题</span>
            <input
              value={form.subtitle}
              onChange={(e) => patchForm({ subtitle: e.target.value })}
              placeholder="英文名或一句话补充"
              className="input"
            />
          </label>
          <label className="block">
            <span className="label">封面色调</span>
            <SelectField
              value={form.accent}
              onChange={(e) => patchForm({ accent: e.target.value })}
              wrapperClassName="block w-full"
              className="input pr-9"
              title="选择封面色调"
            >
              {ACCENTS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </SelectField>
          </label>
          <label className="block">
            <span className="label">地点</span>
            <input value={form.location} onChange={(e) => patchForm({ location: e.target.value })} placeholder="如：Shanghai" className="input" />
          </label>
          <label className="block">
            <span className="label">开始日期</span>
            <input value={form.startDate} onChange={(e) => patchForm({ startDate: e.target.value })} placeholder="2027-03-01" className="input" />
          </label>
          <label className="block">
            <span className="label">结束日期</span>
            <input value={form.endDate} onChange={(e) => patchForm({ endDate: e.target.value })} placeholder="2027-03-05" className="input" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">来源链接</span>
            <input
              value={form.sourceUrl}
              onChange={(e) => patchForm({ sourceUrl: e.target.value })}
              placeholder="https://..."
              className="input"
            />
          </label>
          <label className="block sm:col-span-2 sm:col-start-1 lg:col-span-3">
            <span className="label">简介</span>
            <textarea
              value={form.description}
              onChange={(e) => patchForm({ description: e.target.value })}
              rows={2}
              placeholder="会显示在赛事卡片与详情页头部"
              className="w-full resize-y rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted/60 focus:border-gold focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
            <input
              type="checkbox"
              checked={form.isPublic}
              onChange={(e) => patchForm({ isPublic: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span className="text-[13px] text-ink">公开显示在「赛事存档」</span>
            <span className="text-[11.5px] text-muted">取消勾选后仅管理员可在工作台查看</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
            <input
              type="checkbox"
              checked={form.allowUpload}
              onChange={(e) => patchForm({ allowUpload: e.target.checked })}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span className="text-[13px] text-ink">允许本地牌库上传到此牌集</span>
            <span className="text-[11.5px] text-muted">默认关闭；需同时公开并开启所在空间的「允许上传」</span>
          </label>
        </div>
        {form.allowUpload && form.spaceId !== null && spaces.find((s) => s.id === form.spaceId)?.allowMemberUpload === false && (
          <div
            className="mt-2 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger"
            data-collection-space-upload-hint
          >
            <TriangleAlert size={14} className="mt-0.5 shrink-0" />
            <span>当前所属空间未开启「允许上传」，此牌集的上传开关暂不生效；请先到「空间管理」开启该空间的允许上传。</span>
          </div>
        )}
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
                <button type="button" className="btn btn-sm btn-ghost" onClick={closeForm} disabled={busy}>
                  取消
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveForm()} disabled={busy}>
                  {busy ? <LoaderCircle size={14} className="animate-spin-slow" /> : form.id ? <Pencil size={14} /> : <Plus size={14} />}
                  {form.id ? '保存修改' : '创建牌集'}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'import' && (
          <AdminImport
            collections={collections}
            collectionId={effectiveImportId}
            onCollectionChange={(id) => setImportCollectionId(id)}
            onOpenBoards={(cid) => {
              setBoardsPreset(cid);
              setTab('boards');
            }}
          />
        )}

        {tab === 'boards' && <AdminBoards collections={collections} initialCollectionId={boardsPreset} />}

        {tab === 'users' && <AdminUsers onPendingChange={setPendingCount} />}

        {tab === 'supporters' && <AdminSupporters />}
        {tab === 'ai' && <AdminAi />}
        {tab === 'practice' && <AdminPractice />}
        {tab === 'tags' && <AdminTags />}

        {tab === 'spaces' && (
          <AdminSpaces
            onEditCollection={(id) => {
              const target = collections.find((c) => c.id === id);
              if (!target) return;
              setForm(formFromCollection(target));
              setActionError(null);
              setTab('collections');
            }}
          />
        )}

        {tab === 'system' && <AdminSystem />}

        {tab === 'feedback' && <AdminFeedback />}

        {tab === 'analytics' && <AdminAnalytics />}
      </div>
    </div>
  );
}
