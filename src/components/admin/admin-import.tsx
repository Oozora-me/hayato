'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  FileUp,
  LoaderCircle,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { SelectField } from '@/components/select-field';
import type { CollectionDetail } from '@/lib/server/queries';

interface ImportOutcome {
  ok: true;
  collectionId: number;
  stageId: number;
  roundIds: number[];
  boardsInserted: number;
  filesProcessed: number;
  diagnostics: { file: string; level: string; message: string }[];
  errors: string[];
}

interface AdminImportProps {
  collections: CollectionDetail[];
  collectionId: number;
  onCollectionChange: (id: number) => void;
  onOpenBoards?: (collectionId: number) => void;
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
}

export function AdminImport({ collections, collectionId, onCollectionChange, onOpenBoards }: AdminImportProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const target = collections.find((c) => c.id === collectionId) ?? null;

  const [stageMode, setStageMode] = useState<'new' | 'existing'>('new');
  const [stageId, setStageId] = useState<number | ''>('');
  const [stageTitle, setStageTitle] = useState('');
  const [roundMode, setRoundMode] = useState<'perFile' | 'single'>('perFile');
  const [roundTitle, setRoundTitle] = useState('');
  const [files, setFiles] = useState<{ name: string; content: string }[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportOutcome | null>(null);

  useEffect(() => {
    setStageMode('new');
    setStageId('');
    setStageTitle('');
    setResult(null);
    setError(null);
  }, [collectionId]);

  const addFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    const loaded: { name: string; content: string }[] = [];
    setError(null);
    for (const file of arr) {
      if (file.size > 20 * 1024 * 1024) {
        setError(`${file.name} 超过 20MB，已跳过`);
        continue;
      }
      try {
        loaded.push({ name: file.name, content: await file.text() });
      } catch {
        setError(`无法读取 ${file.name}`);
      }
    }
    if (loaded.length > 0) setFiles((prev) => [...prev, ...loaded]);
  };

  const pending = useMemo(() => files.length + (pasteText.trim() ? 1 : 0), [files.length, pasteText]);

  const submit = async () => {
    if (!target) {
      setError('请先选择目标牌集');
      return;
    }
    const list = [...files];
    if (pasteText.trim()) list.push({ name: `粘贴的牌谱-${stamp()}.pbn`, content: pasteText });
    if (list.length === 0) {
      setError('请先选择或粘贴要导入的 PBN 内容');
      return;
    }
    if (stageMode === 'existing' && !stageId) {
      setError('请选择要追加到的阶段');
      return;
    }
    if (roundMode === 'single' && list.length > 1 && !roundTitle.trim()) {
      setError('合并为一轮时，请填写轮次标题');
      return;
    }
    const totalSize = list.reduce((sum, f) => sum + f.content.length, 0);
    if (totalSize > 40 * 1024 * 1024) {
      setError('单次导入内容超过 40MB，请分批导入');
      return;
    }

    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/admin/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionId: target.id,
          stageId: stageMode === 'existing' && stageId ? Number(stageId) : null,
          stageTitle: stageMode === 'new' ? stageTitle.trim() || undefined : undefined,
          oneRoundPerFile: roundMode === 'perFile',
          roundTitle: roundTitle.trim() || undefined,
          files: list,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<ImportOutcome> & { error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? `导入失败（HTTP ${res.status}）`);
      setResult(json as ImportOutcome);
      setFiles([]);
      setPasteText('');
      setRoundTitle('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };

  if (collections.length === 0) {
    return (
      <div className="card flex flex-col items-center px-6 py-14 text-center">
        <div className="text-[15px] font-semibold text-ink">还没有牌集可以导入</div>
        <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-muted">
          请先到「牌集管理」标签页新建一个牌集，再回来导入 PBN 文件。
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.05fr]">
      {/* 左侧：导入配置 */}
      <div className="space-y-4">
        <div className="card space-y-4 p-5">
          <div>
            <label className="label" htmlFor="import-collection">
              目标牌集
            </label>
            <SelectField
              id="import-collection"
              value={collectionId}
              onChange={(e) => onCollectionChange(Number(e.target.value))}
              wrapperClassName="block w-full"
              className="input pr-9"
              title="选择要导入的牌集"
            >
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}（{c.boardCount} 条记录）
                </option>
              ))}
            </SelectField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="import-stage">
                归入阶段
              </label>
              <SelectField
                id="import-stage"
                value={stageMode === 'existing' ? String(stageId) : 'new'}
                onChange={(e) => {
                  if (e.target.value === 'new') {
                    setStageMode('new');
                    setStageId('');
                  } else {
                    setStageMode('existing');
                    setStageId(Number(e.target.value));
                  }
                }}
                wrapperClassName="block w-full"
                className="input pr-9"
                title="选择归入的阶段"
              >
                <option value="new">＋ 新建阶段</option>
                {(target?.stages ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    追加到：{s.title}
                  </option>
                ))}
              </SelectField>
            </div>
            {stageMode === 'new' ? (
              <div>
                <label className="label" htmlFor="import-stage-title">
                  新阶段名称
                </label>
                <input
                  id="import-stage-title"
                  value={stageTitle}
                  onChange={(e) => setStageTitle(e.target.value)}
                  placeholder="如：循环赛 / 决赛 / 我的牌局"
                  className="input"
                />
              </div>
            ) : (
              <div className="flex items-end pb-1 text-[12px] text-muted">
                新轮次会追加到所选阶段的末尾。
              </div>
            )}
          </div>

          <div>
            <span className="label">轮次组织方式</span>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setRoundMode('perFile')}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  roundMode === 'perFile' ? 'border-primary bg-primary-soft/60' : 'border-line bg-surface hover:border-line-strong'
                }`}
              >
                <div className="text-[13px] font-semibold text-ink">每个文件独立成一轮</div>
                <div className="mt-1 text-[11.5px] leading-relaxed text-muted">推荐。轮次标题取自文件内 Round 标签或文件名。</div>
              </button>
              <button
                type="button"
                onClick={() => setRoundMode('single')}
                className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  roundMode === 'single' ? 'border-primary bg-primary-soft/60' : 'border-line bg-surface hover:border-line-strong'
                }`}
              >
                <div className="text-[13px] font-semibold text-ink">合并为一轮</div>
                <div className="mt-1 text-[11.5px] leading-relaxed text-muted">多个文件（如开室与闭室）合并进同一个轮次。</div>
              </button>
            </div>
          </div>

          {(roundMode === 'single' || files.length + (pasteText.trim() ? 1 : 0) <= 1) && (
            <div>
              <label className="label" htmlFor="import-round-title">
                轮次标题（可选）
              </label>
              <input
                id="import-round-title"
                value={roundTitle}
                onChange={(e) => setRoundTitle(e.target.value)}
                placeholder={roundMode === 'single' ? '如：循环赛 · 第 16 轮' : '仅单个文件时生效；留空自动生成'}
                className="input"
              />
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-[18px] font-bold tracking-tight text-ink">PBN 文件</h3>
            <span className="text-[12px] text-muted tnum">{pending} 个待导入</span>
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
            className={`mt-3 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
              dragActive ? 'border-gold bg-gold-soft/50' : 'border-line bg-surface-2/40'
            }`}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Upload size={18} />
            </span>
            <div className="mt-2 text-[13px] text-ink-2">拖入 PBN 文件，或</div>
            <button type="button" className="btn btn-sm btn-primary mt-2.5" onClick={() => inputRef.current?.click()}>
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
                  <span className="min-w-0 flex-1 truncate text-ink" title={f.name}>
                    {f.name}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-muted tnum">{(f.content.length / 1024).toFixed(1)} KB</span>
                  <button
                    type="button"
                    className="btn-icon h-6 w-6 shrink-0 hover:bg-danger-soft hover:text-danger"
                    onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    title="移除"
                    aria-label="移除"
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4">
            <label className="label" htmlFor="import-paste">
              或粘贴 PBN 文本（作为 1 个文件）
            </label>
            <textarea
              id="import-paste"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              spellCheck={false}
              placeholder={'[Event "..."]\n[Board "1"]\n...'}
              className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink placeholder:text-muted/45 focus:border-gold focus:outline-none"
            />
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" /> <span>{error}</span>
            </div>
          )}

          <button type="button" onClick={submit} disabled={busy || pending === 0} className="btn btn-primary mt-5 w-full">
            {busy ? <LoaderCircle size={15} className="animate-spin-slow" /> : <Upload size={15} />}
            {busy ? '正在导入…' : `开始导入${pending > 0 ? `（${pending} 个文件）` : ''}`}
          </button>
        </div>
      </div>

      {/* 右侧：导入结果与说明 */}
      <div className="space-y-4">
        {result ? (
          <div className="card animate-pop p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <Check size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-[21px] font-bold tracking-tight text-ink">导入完成</h3>
                <p className="mt-1 text-[13px] text-ink-2">
                  共处理 <strong className="text-ink">{result.filesProcessed}</strong> 个文件，写入{' '}
                  <strong className="text-ink">{result.boardsInserted}</strong> 条牌局记录，生成{' '}
                  <strong className="text-ink">{result.roundIds.length}</strong> 个轮次。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {result.roundIds.slice(0, 6).map((rid, i) => (
                    <Link key={rid} href={`/rounds/${rid}`} target="_blank" className="btn btn-sm btn-surface">
                      查看轮次 {i + 1} <ArrowRight size={13} />
                    </Link>
                  ))}
                  {onOpenBoards && (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => onOpenBoards(result.collectionId)}>
                      在牌局管理中查看
                    </button>
                  )}
                </div>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="mt-4 rounded-xl border border-danger/30 bg-danger-soft/50 px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-danger">
                  <CircleAlert size={14} /> {result.errors.length} 个错误
                </div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[12px] leading-relaxed text-danger">
                  {result.errors.slice(0, 10).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                  {result.errors.length > 10 && <li>另有 {result.errors.length - 10} 条…</li>}
                </ul>
              </div>
            )}

            {result.diagnostics.length > 0 && (
              <div className="mt-3 rounded-xl border border-gold/35 bg-gold-soft/40 px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-gold">
                  <TriangleAlert size={14} /> 解析提示 {result.diagnostics.length} 条
                </div>
                <ul className="mt-1.5 max-h-56 space-y-1 overflow-y-auto text-[12px] leading-relaxed text-ink-2">
                  {result.diagnostics.slice(0, 30).map((d, i) => (
                    <li key={i}>
                      <span className="font-mono text-[11px] text-muted">{d.file}</span> ·{' '}
                      <span className={d.level === 'warn' ? 'text-gold' : 'text-danger'}>{d.message}</span>
                    </li>
                  ))}
                  {result.diagnostics.length > 30 && <li>另有 {result.diagnostics.length - 30} 条…</li>}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line px-5 py-10 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
              <Upload size={19} />
            </span>
            <div className="mt-3 text-[14px] font-medium text-ink">导入结果会显示在这里</div>
            <p className="mx-auto mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-muted">
              支持一次导入多个 PBN 文件（单次最多 200 个）。导入时可选择新建或追加阶段，也可把多个文件合并为同一轮。
            </p>
          </div>
        )}

        <div className="card p-5">
          <h3 className="font-display text-[17px] font-bold tracking-tight text-ink">导入小贴士</h3>
          <ul className="mt-3 space-y-2.5 text-[12.5px] leading-relaxed text-ink-2">
            <li className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
              <span>
                <strong className="text-ink">同轮次、同桌的开室 / 闭室</strong>会按 <code className="rounded bg-surface-2 px-1">Table</code> 与{' '}
                <code className="rounded bg-surface-2 px-1">Room</code> 标签自动配对：在轮次页可按牌桌切换查看，同一副牌的两份记录归为一组。
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
              <span>
                <strong className="text-ink">轮次标题</strong>优先取文件内的 <code className="rounded bg-surface-2 px-1">Round</code> 标签，否则使用文件名；导入后可在牌集管理中删除或重新导入。
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
              <span>
                导入的牌局、叫牌与出牌会完整保留。需要修改某副牌时，到「牌局管理」点「编辑」进入工作台即可。
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
              <span>导入后的牌集可在「牌集管理」中设为私密（仅管理员可见）或公开（出现在赛事存档）。</span>
            </li>
          </ul>
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-surface-2/60 px-3 py-2.5 text-[12px] text-muted">
            <Download size={14} className="shrink-0" /> 需要样例？可先下载赛事存档中的任一轮次 PBN，再导入到自己的牌集。
          </div>
        </div>
      </div>
    </div>
  );
}
