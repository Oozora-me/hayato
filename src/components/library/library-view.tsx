'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CircleCheck,
  CloudUpload,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  ImageUp,
  LoaderCircle,
  Plus,
  Server,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { createEmptyBoard } from '@/lib/core/pbn';
import { SelectField } from '@/components/select-field';
import { serializeBoard } from '@/lib/core/serialize';
import {
  createLocalCollectionFromFiles,
  deleteLocalCollection,
  listLocalCollections,
  type LocalCollection,
  type LocalImportFile,
  type LocalImportResult,
} from '@/lib/client/local-store';
import { ScreenshotImport } from './screenshot-import';

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function downloadCollection(collection: LocalCollection) {
  const text = `${collection.boards.map((b) => b.pbn.trimEnd()).join('\n\n')}\n`;
  const blob = new Blob([text], { type: 'application/x-pbn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${collection.title.replace(/[\\/:*?"<>|\s]+/g, '-') || 'local'}.pbn`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface LibraryUploadTarget {
  slug: string;
  title: string;
  subtitle: string;
  isPersonal?: boolean;
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  isPrimarySpace: boolean;
}

interface UploadTargetGroup {
  spaceSlug: string;
  spaceTitle: string;
  isPrimarySpace: boolean;
  targets: LibraryUploadTarget[];
}

export function LibraryView({
  uploadTargets = [],
  loggedIn = false,
  isAdmin = false,
}: {
  uploadTargets?: LibraryUploadTarget[];
  loggedIn?: boolean;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedSpaceSlug, setSelectedSpaceSlug] = useState(uploadTargets[0]?.spaceSlug ?? '');
  const [targetSlug, setTargetSlug] = useState(uploadTargets[0]?.slug ?? '');

  // 服务端已按「主空间优先 → 空间顺序 → 同空间个人牌集优先」排好序，这里只做按空间分组
  const targetGroups = useMemo<UploadTargetGroup[]>(() => {
    const groups: UploadTargetGroup[] = [];
    for (const target of uploadTargets) {
      const existing = groups.find((g) => g.spaceSlug === target.spaceSlug);
      if (existing) existing.targets.push(target);
      else
        groups.push({
          spaceSlug: target.spaceSlug,
          spaceTitle: target.spaceTitle,
          isPrimarySpace: target.isPrimarySpace,
          targets: [target],
        });
    }
    return groups;
  }, [uploadTargets]);
  const currentGroup =
    targetGroups.find((g) => g.spaceSlug === selectedSpaceSlug) ?? targetGroups[0] ?? null;
  const selectedTarget =
    uploadTargets.find((t) => t.slug === targetSlug) ?? currentGroup?.targets[0] ?? null;

  useEffect(() => {
    if (targetGroups.length === 0) {
      setSelectedSpaceSlug('');
      setTargetSlug('');
      return;
    }
    const group = targetGroups.find((g) => g.spaceSlug === selectedSpaceSlug);
    if (!group || !group.targets.some((t) => t.slug === targetSlug)) {
      const first = targetGroups[0]!;
      setSelectedSpaceSlug(first.spaceSlug);
      setTargetSlug(first.targets[0]?.slug ?? '');
    }
  }, [targetGroups, selectedSpaceSlug, targetSlug]);

  const handleSpaceChange = (nextSpaceSlug: string) => {
    setSelectedSpaceSlug(nextSpaceSlug);
    const group = targetGroups.find((g) => g.spaceSlug === nextSpaceSlug) ?? targetGroups[0];
    setTargetSlug(group?.targets[0]?.slug ?? '');
    setPublishMsg(null);
  };

  const [collections, setCollections] = useState<LocalCollection[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [files, setFiles] = useState<LocalImportFile[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [result, setResult] = useState<LocalImportResult | null>(null);
  const [creatingBlank, setCreatingBlank] = useState(false);
  const [shotOpen, setShotOpen] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [publishMsg, setPublishMsg] = useState<
    { kind: 'ok'; text: string; href?: string } | { kind: 'err'; text: string } | null
  >(null);

  const refresh = useCallback(async () => {
    try {
      const rows = await listLocalCollections();
      setCollections(rows);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '读取本地牌库失败');
      setCollections([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addFiles = useCallback(async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    const loaded: LocalImportFile[] = [];
    setImportError(null);
    for (const file of arr) {
      if (file.size > 12 * 1024 * 1024) {
        setImportError(`${file.name} 超过 12MB，已跳过`);
        continue;
      }
      try {
        const content = await file.text();
        loaded.push({ name: file.name, content });
      } catch {
        setImportError(`无法读取 ${file.name}`);
      }
    }
    if (loaded.length > 0) setFiles((prev) => [...prev, ...loaded]);
  }, []);

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const importAll = async () => {
    const list: LocalImportFile[] = [...files];
    if (pasteText.trim()) {
      list.push({ name: `粘贴的牌谱-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.pbn`, content: pasteText });
    }
    if (list.length === 0) {
      setImportError('请先选择 PBN 文件，或在下方粘贴 PBN 文本');
      return;
    }
    setBusy(true);
    setImportError(null);
    setResult(null);
    try {
      const res = await createLocalCollectionFromFiles(list, titleInput);
      setResult(res);
      setFiles([]);
      setPasteText('');
      setTitleInput('');
      await refresh();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };

  const createBlank = async () => {
    setCreatingBlank(true);
    setImportError(null);
    try {
      const content = serializeBoard(createEmptyBoard(1));
      const res = await createLocalCollectionFromFiles([{ name: '空白牌局.pbn', content }], '未命名牌局');
      router.push(`/local/${res.collection.id}?edit=1`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '新建失败');
      setCreatingBlank(false);
    }
  };

  const handleDelete = async (collection: LocalCollection) => {
    if (!window.confirm(`确定删除本地牌集「${collection.title}」吗？该操作不可恢复。`)) return;
    try {
      await deleteLocalCollection(collection.id);
      await refresh();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '删除失败');
    }
  };

  const publishCollection = async (collection: LocalCollection) => {
    if (uploadingId) return;
    if (!targetSlug) {
      setPublishMsg({
        kind: 'err',
        text: loggedIn ? '当前账号还没有可上传的牌集，请联系管理员分配空间 / 开通上传' : '上传到云端需要先登录账号',
      });
      return;
    }
    const content = `${collection.boards.map((b) => b.pbn.trim()).join('\n\n')}\n`;
    if (!content.trim()) {
      setPublishMsg({ kind: 'err', text: '这个牌集里还没有牌局，无法上传' });
      return;
    }
    setUploadingId(collection.id);
    setPublishMsg(null);
    try {
      const res = await fetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionSlug: targetSlug,
          title: collection.title,
          note: `由本地牌库上传 · ${collection.boards.length} 副牌`,
          files: [{ name: `${collection.title}.pbn`, content }],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        boardsInserted?: number;
        collectionSlug?: string;
        collectionTitle?: string;
        collectionSpaceTitle?: string;
        roundHref?: string;
      };
      if (res.status === 401) {
        setPublishMsg({
          kind: 'err',
          text: '上传到云端需要先登录账号：登录后回到本地牌库重试即可。',
        });
        return;
      }
      if (!res.ok) {
        setPublishMsg({ kind: 'err', text: data.error ?? `上传失败（HTTP ${res.status}）` });
        return;
      }
      const targetLabel = `${data.collectionSpaceTitle ? `${data.collectionSpaceTitle} · ` : ''}${data.collectionTitle ?? '云端牌集'}`;
      setPublishMsg({
        kind: 'ok',
        text: `已上传到「${targetLabel}」· ${data.boardsInserted ?? collection.boards.length} 副牌，已生成新轮次`,
        href: data.roundHref ?? (data.collectionSlug ? `/events/${data.collectionSlug}` : undefined),
      });
    } catch (err) {
      setPublishMsg({ kind: 'err', text: err instanceof Error ? err.message : '上传失败' });
    } finally {
      setUploadingId(null);
    }
  };

  const totalPending = files.length + (pasteText.trim() ? 1 : 0);

  return (
    <div className="container-page py-9 lg:py-12">
      <div className="max-w-3xl">
        <div className="eyebrow inline-flex items-center gap-2">
          <FolderOpen size={13} /> 本地牌库
        </div>
        <h1 className="mt-3 font-display text-[38px] font-bold leading-tight tracking-tight text-ink sm:text-[44px]">我的本地牌谱</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
          把任意 PBN 文件拖进来，就能在浏览器里解析、编辑、做双明手分析和投屏演示。本地牌库保存在当前浏览器的 IndexedDB 中，
          <strong className="font-semibold text-ink">不会自动上传到服务器</strong>；需要同步到线上时，先选择有上传权限的空间与目标牌集（默认优先你的主空间），再点牌集右上角的「上传云端」按钮（登录后即可上传到自己的个人牌集；管理员或空间编辑者可上传到开启上传权限的云端牌集）。
        </p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        {/* 导入区 */}
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-[21px] font-bold tracking-tight text-ink">导入 PBN</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setShotOpen(true)} className="btn btn-sm btn-surface" title="上传桥牌截图，识别四家手牌与定约后导入">
                <ImageUp size={14} /> 截图识别导入
              </button>
              <button type="button" onClick={createBlank} disabled={creatingBlank} className="btn btn-sm btn-surface" title="创建一副空白牌局，立即进入编辑器">
                {creatingBlank ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Plus size={14} />} 新建空白牌局
              </button>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer?.files?.length) void addFiles(e.dataTransfer.files);
            }}
            className={`mt-4 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
              dragActive ? 'border-gold bg-gold-soft/50' : 'border-line bg-surface-2/40 hover:border-line-strong'
            }`}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Upload size={20} />
            </span>
            <div className="mt-3 text-[14px] font-medium text-ink">把 PBN 文件拖到这里</div>
            <p className="mt-1 text-[12.5px] text-muted">支持一次选择多个 .pbn / .txt 文件（每个文件可含多副牌）</p>
            <button type="button" className="btn btn-sm btn-primary mt-4" onClick={() => inputRef.current?.click()}>
              <FileUp size={14} /> 选择文件
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pbn,.txt,text/plain"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {files.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[12.5px]">
                  <FileUp size={14} className="shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate font-medium text-ink" title={f.name}>
                    {f.name}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-muted tnum">{(f.content.length / 1024).toFixed(1)} KB</span>
                  <button
                    type="button"
                    className="btn-icon h-6 w-6 shrink-0 hover:bg-danger-soft hover:text-danger"
                    onClick={() => removeFile(i)}
                    title="移除这个文件"
                    aria-label="移除这个文件"
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4">
            <label className="label" htmlFor="library-paste">
              或直接粘贴 PBN 文本
            </label>
            <textarea
              id="library-paste"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={5}
              spellCheck={false}
              placeholder={'[Event "我的牌局"]\n[Board "1"]\n[Deal "N:..."]\n[Auction "N"]\n...'}
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink placeholder:text-muted/45 focus:border-gold focus:outline-none"
            />
          </div>

          <div className="mt-4">
            <label className="label" htmlFor="library-title">
              牌集名称（可选，留空则取文件内 Event / 文件名）
            </label>
            <input
              id="library-title"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="例如：周四俱乐部牌局"
              className="input"
            />
          </div>

          {importError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12px] text-muted tnum">
              已选择 {files.length} 个文件{pasteText.trim() ? ' + 1 段粘贴文本' : ''}
            </span>
            <button type="button" className="btn btn-primary" onClick={importAll} disabled={busy || totalPending === 0}>
              {busy ? <LoaderCircle size={15} className="animate-spin-slow" /> : <Upload size={15} />}
              {busy ? '正在解析并保存…' : '导入为本地牌集'}
            </button>
          </div>

          {result && (
            <div className="animate-pop mt-4 rounded-2xl border border-success/30 bg-success-soft/50 px-4 py-3.5">
              <div className="flex items-start gap-2.5">
                <CircleCheck size={17} className="mt-0.5 shrink-0 text-success" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold text-ink">
                    已导入「{result.collection.title}」· {result.boardsImported} 条牌局
                  </div>
                  {result.warnings.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[12px] text-ink-2">
                      {result.warnings.slice(0, 4).map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                      {result.warnings.length > 4 && <li>另有 {result.warnings.length - 4} 条提示…</li>}
                    </ul>
                  )}
                  {result.errors.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[12px] text-danger">
                      {result.errors.slice(0, 4).map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                      {result.errors.length > 4 && <li>另有 {result.errors.length - 4} 条问题…</li>}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link href={`/local/${result.collection.id}`} className="btn btn-sm btn-primary">
                      打开牌集 <ArrowRight size={14} />
                    </Link>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setResult(null)}>
                      继续导入
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 本地牌库列表 */}
        <section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[21px] font-bold tracking-tight text-ink">本地牌库</h2>
            {collections && collections.length > 0 && <span className="text-[12px] text-muted">{collections.length} 个牌集</span>}
          </div>

          {uploadTargets.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface-2/40 px-3.5 py-2.5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <label htmlFor="library-upload-space" className="shrink-0 text-[12px] text-muted">
                  上传到空间
                </label>
                <SelectField
                  id="library-upload-space"
                  value={currentGroup?.spaceSlug ?? ''}
                  onChange={(e) => handleSpaceChange(e.target.value)}
                  wrapperClassName="min-w-0 flex-1 basis-40"
                  className="h-8 w-full rounded-xl border border-line bg-surface pl-3 pr-8 py-1 text-[12.5px] text-ink focus:border-gold focus:outline-none"
                  title="选择要上传到的空间（主空间优先）"
                >
                  {targetGroups.map((group) => (
                    <option key={group.spaceSlug} value={group.spaceSlug}>
                      {group.spaceTitle}
                      {group.isPrimarySpace ? '（主空间）' : ''}
                    </option>
                  ))}
                </SelectField>
              </div>
              {currentGroup && currentGroup.targets.length > 1 ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <label htmlFor="library-upload-target" className="shrink-0 text-[12px] text-muted">
                    目标牌集
                  </label>
                  <SelectField
                    id="library-upload-target"
                    value={targetSlug}
                    onChange={(e) => {
                      setTargetSlug(e.target.value);
                      setPublishMsg(null);
                    }}
                    wrapperClassName="min-w-0 flex-1 basis-40"
                    className="h-8 w-full rounded-xl border border-line bg-surface pl-3 pr-8 py-1 text-[12.5px] text-ink focus:border-gold focus:outline-none"
                    title="选择该空间内的目标牌集"
                  >
                    {currentGroup.targets.map((t) => (
                      <option key={t.slug} value={t.slug}>
                        {t.title}
                        {t.isPersonal ? '（个人牌集）' : ''}
                      </option>
                    ))}
                  </SelectField>
                </div>
              ) : selectedTarget ? (
                <div className="flex min-w-0 items-center gap-1.5 text-[12px]" data-upload-target-label>
                  <span className="shrink-0 text-muted">目标牌集</span>
                  <span className="truncate font-medium text-ink" title={selectedTarget.subtitle || selectedTarget.title}>
                    {selectedTarget.title}
                    {selectedTarget.isPersonal ? '（个人牌集）' : ''}
                  </span>
                </div>
              ) : null}
            </div>
          ) : !loggedIn ? (
            <div className="mt-3 rounded-2xl border border-dashed border-line px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
              登录后即可上传到自己的个人牌集（由注册 / 加入的空间自动创建）。
              <Link href="/login?next=/library" className="link-quiet mx-1">
                去登录
              </Link>
              或
              <Link href="/register?next=/library" className="link-quiet mx-1">
                注册账号
              </Link>
              。
            </div>
          ) : isAdmin ? (
            <div className="mt-3 rounded-2xl border border-dashed border-line px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
              当前没有开放上传的公开牌集。管理员可在
              <Link href="/admin" target="_blank" className="link-quiet mx-1">
                管理后台
              </Link>
              为某个牌集打开「允许本地牌库上传」。
            </div>
          ) : (
            <div className="mt-3 rounded-2xl border border-dashed border-line px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
              当前账号还没有可上传的牌集，请联系管理员将你加入开放成员上传的空间，或在空间中授予编辑者权限。
            </div>
          )}

          {publishMsg && (
            <div
              className={`animate-pop mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-relaxed ${
                publishMsg.kind === 'ok' ? 'border-success/30 bg-success-soft/50 text-ink' : 'border-danger/30 bg-danger-soft/60 text-danger'
              }`}
            >
              {publishMsg.kind === 'ok' ? (
                <CircleCheck size={15} className="mt-0.5 shrink-0 text-success" />
              ) : (
                <TriangleAlert size={15} className="mt-0.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <span>{publishMsg.text}</span>
                {publishMsg.kind === 'ok' && publishMsg.href && (
                  <Link href={publishMsg.href} className="link-quiet ml-2 inline-flex items-center gap-0.5 font-medium">
                    查看上传结果 <ArrowRight size={12} />
                  </Link>
                )}
                {publishMsg.kind === 'err' && publishMsg.text.includes('/admin') && (
                  <Link href="/admin" target="_blank" className="link-quiet ml-2 inline-flex items-center gap-0.5 font-medium">
                    打开管理后台 <ArrowRight size={12} />
                  </Link>
                )}
                {publishMsg.kind === 'err' && !loggedIn && publishMsg.text.includes('登录') && (
                  <Link href="/login?next=/library" className="link-quiet ml-2 inline-flex items-center gap-0.5 font-medium">
                    去登录 <ArrowRight size={12} />
                  </Link>
                )}
              </div>
              <button type="button" className="btn-icon h-6 w-6 shrink-0" onClick={() => setPublishMsg(null)} aria-label="关闭提示" title="关闭提示">
                <X size={13} />
              </button>
            </div>
          )}

          {loadError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" /> {loadError}
            </div>
          )}

          {collections === null ? (
            <div className="mt-4 space-y-3">
              <div className="skeleton h-24 rounded-2xl" />
              <div className="skeleton h-24 rounded-2xl" />
            </div>
          ) : collections.length === 0 ? (
            <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-line px-5 py-10 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
                <HardDrive size={19} />
              </span>
              <div className="mt-3 text-[14px] font-medium text-ink">本地牌库还是空的</div>
              <p className="mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-muted">
                在左侧拖入或粘贴 PBN 文件，导入后的牌集会出现在这里。也可以新建一副空白牌局，从零开始录入。
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {collections.map((c) => (
                <li key={c.id} className="card p-4 transition-shadow hover:shadow-[var(--shadow-float)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/local/${c.id}`} className="block truncate font-display text-[18px] font-bold text-ink hover:text-primary">
                        {c.title}
                      </Link>
                      <div className="mt-1 text-[12px] text-muted tnum">
                        {c.boards.length} 条牌局 · {c.sourceFiles.length} 个来源文件 · 更新于 {formatTime(c.updatedAt)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-gold/45 bg-gold-soft/45 px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:border-gold hover:bg-gold-soft hover:text-gold disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={() => void publishCollection(c)}
                        disabled={uploadingId !== null || uploadTargets.length === 0}
                        title={
                          uploadTargets.length === 0
                            ? loggedIn
                              ? '当前账号没有可上传的牌集'
                              : '登录后可上传到自己的个人牌集'
                            : selectedTarget
                              ? `上传到「${selectedTarget.spaceTitle}${selectedTarget.isPrimarySpace ? '（主空间）' : ''} · ${selectedTarget.title}」`
                              : '上传到云端牌集'
                        }
                        aria-label="上传到云端牌库"
                      >
                        {uploadingId === c.id ? (
                          <LoaderCircle size={14} className="animate-spin-slow" />
                        ) : (
                          <CloudUpload size={14} />
                        )}
                        <span className="hidden sm:inline">{uploadingId === c.id ? '上传中…' : '上传云端'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-icon h-8 w-8"
                        onClick={() => downloadCollection(c)}
                        title="下载整个牌集为 PBN"
                        aria-label="下载 PBN"
                      >
                        <Download size={15} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon h-8 w-8 hover:bg-danger-soft hover:text-danger"
                        onClick={() => handleDelete(c)}
                        title="删除这个本地牌集"
                        aria-label="删除牌集"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] text-muted">
                      {c.sourceFiles.length > 0 ? c.sourceFiles.slice(0, 2).join('、') + (c.sourceFiles.length > 2 ? ` 等` : '') : '手动创建'}
                    </span>
                    <Link href={`/local/${c.id}`} className="btn btn-sm btn-surface">
                      打开工作台 <ArrowRight size={13} />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-5 rounded-2xl border border-line bg-surface-2/40 px-4 py-3.5 text-[12.5px] leading-relaxed text-muted">
            <div className="flex items-center gap-1.5 font-semibold text-ink-2">
              <Server size={14} /> 想让牌谱在多台设备、团队成员之间共享？
            </div>
            <p className="mt-1.5">
              本地牌库只存在当前浏览器里。点牌集上的
              <CloudUpload size={12} className="mx-1 inline align-[-1px]" />
              「上传云端」按钮上传到上面选中的空间与目标牌集（每次上传生成一个新轮次）。可选择自己有上传权限的空间，列表会优先显示你的主空间；普通用户上传到对应空间的个人牌集，空间编辑者与管理员可上传到开启上传权限的云端牌集。
            </p>
          </div>
        </section>
      </div>

      <ScreenshotImport
        open={shotOpen}
        onClose={() => setShotOpen(false)}
        onImported={() => {
          void refresh();
        }}
      />
    </div>
  );
}
