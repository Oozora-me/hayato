'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CircleCheck,
  CircleHelp,
  ImageUp,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  Settings2,
  Sparkles,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import { createLocalCollectionFromFiles } from '@/lib/client/local-store';
import { ToastViewport, useToast } from '@/components/toast';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

export interface VisionBoardResult {
  boardNo: number;
  pbn: string | null;
  dealer: 'N' | 'E' | 'S' | 'W';
  dealerAssumed: boolean;
  vulnerable: 'None' | 'NS' | 'EW' | 'All';
  vulAssumed: boolean;
  contract: string | null;
  declarer: 'N' | 'E' | 'S' | 'W' | null;
  result: number | null;
  auctionIncluded: boolean;
  cardsDetected: boolean;
  confidence: string;
  notes: string;
  issues: string[];
}

interface VisionResponse {
  ok: true;
  boards: VisionBoardResult[];
  model: string;
  ms: number;
}

interface VisionSettings {
  baseUrl: string;
  model: string;
  apiKey: string;
}

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const SETTINGS_KEY = 'bd-vision-settings';

const VUL_LABEL: Record<VisionBoardResult['vulnerable'], string> = {
  None: '双无',
  NS: '南北有局',
  EW: '东西有局',
  All: '双有',
};

const SEAT_LABEL: Record<string, string> = { N: '北', E: '东', S: '南', W: '西' };
const CONFIDENCE_LABEL: Record<string, string> = { high: '高', medium: '中', low: '低' };

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('无法读取图片'));
    reader.readAsDataURL(file);
  });
}

async function compressImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解析这张图片'));
      el.src = objectUrl;
    });
    const maxSide = 2400;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return readAsDataUrl(file);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function defaultTitle(result: VisionResponse | null): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const first = result?.boards[0];
  if (first?.contract && first.contract !== 'Pass') {
    return `截图识别 · ${first.contract}${first.declarer ? ` ${first.declarer}` : ''} · ${stamp}`;
  }
  return `截图识别 · ${stamp}`;
}

interface ScreenshotImportProps {
  open: boolean;
  onClose: () => void;
  onImported: (info: { collectionId: string; title: string; boards: number }) => void;
}

export function ScreenshotImport({ open, onClose, onImported }: ScreenshotImportProps) {
  useBodyScrollLock(open);
  const { toast, show: showToast, dismiss: dismissToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const [settings, setSettings] = useState<VisionSettings>({ baseUrl: DEFAULT_BASE_URL, model: '', apiKey: '' });
  const [image, setImage] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionResponse | null>(null);
  const [pbnDraft, setPbnDraft] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [imported, setImported] = useState<{ collectionId: string; title: string; boards: number } | null>(null);
  const [serverVision, setServerVision] = useState<{ builtin: boolean; model: string } | null>(null);

  useEffect(() => {
    if (!open) {
      // 关闭后清空本次会话的图片、识别结果与导入状态，避免下次打开残留上一张图
      setImage(null);
      setPreviewOpen(false);
      setDragActive(false);
      setBusy(false);
      setError(null);
      setResult(null);
      setPbnDraft('');
      setImporting(false);
      setImportError(null);
      setImported(null);
      return;
    }
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<VisionSettings>;
        setSettings({
          baseUrl: saved.baseUrl?.trim() || DEFAULT_BASE_URL,
          model: saved.model ?? '',
          apiKey: saved.apiKey ?? '',
        });
      }
    } catch {
      /* ignore */
    }
    let cancelled = false;
    fetch('/api/vision/parse')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { builtin?: boolean; model?: string } | null) => {
        if (!cancelled && data) setServerVision({ builtin: Boolean(data.builtin), model: data.model ?? '' });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  // 识别结果出现后自动滚到结果区，避免用户还要手动往下滑
  useEffect(() => {
    if (!result) return;
    const raf = window.requestAnimationFrame(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [result]);

  const loadImageFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('请选择图片文件（PNG / JPG / WebP）');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setError('图片超过 30MB，请压缩后再试');
      return;
    }
    setError(null);
    setImportError(null);
    setResult(null);
    setPbnDraft('');
    setImported(null);
    try {
      setImage(await compressImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取图片');
    }
  }, []);

  // 对话框打开时支持直接 Ctrl+V 粘贴截图
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void loadImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, loadImageFile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewOpen) {
        setPreviewOpen(false);
        return;
      }
      if (!busy && !importing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, importing, onClose, previewOpen]);

  if (!open) {
    return null;
  }

  const recognize = async () => {
    if (!image) {
      setError('请先选择或粘贴一张牌局截图');
      return;
    }
    setBusy(true);
    setError(null);
    setImportError(null);
    setResult(null);
    setPbnDraft('');
    setImported(null);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
    try {
      const ownKey = settings.apiKey.trim();
      // 未填写自己的 Key 时使用服务端内置视觉模型，不携带客户端默认地址/模型
      const res = await fetch('/api/vision/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          ownKey
            ? {
                image,
                apiKey: ownKey,
                baseUrl: settings.baseUrl.trim() || undefined,
                model: settings.model.trim() || undefined,
              }
            : { image },
        ),
      });
      const data = (await res.json().catch(() => ({}))) as VisionResponse | { error?: string; message?: string };
      if (!res.ok) {
        const err = data as { error?: string; message?: string };
        setError(err.message || err.error || `识别失败（HTTP ${res.status}）`);
        return;
      }
      const ok = data as VisionResponse;
      setResult(ok);
      const combined = ok.boards
        .map((b) => b.pbn)
        .filter((p): p is string => Boolean(p))
        .join('\n\n');
      setPbnDraft(combined ? `${combined}\n` : '');
      if (ok.boards.every((b) => !b.pbn)) {
        setError('识别出了部分信息，但四家手牌不完整，暂时无法生成可用的 PBN，请换一张更清晰的截图重试。');
      }
    } catch (err) {
      setError(`识别请求失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const doImport = async () => {
    const content = pbnDraft.trim();
    if (!content) {
      setImportError('没有可导入的 PBN 内容');
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const title = defaultTitle(result);
      const res = await createLocalCollectionFromFiles([{ name: `截图识别-${Date.now()}.pbn`, content }], title);
      const info = { collectionId: res.collection.id, title: res.collection.title, boards: res.boardsImported };
      setImported(info);
      onImported(info);
      showToast(
        <>
          已导入本地牌库「{info.title}」· {info.boards} 副牌
          <Link href={`/local/${info.collectionId}`} className="ml-2" onClick={onClose}>
            打开牌局 <ArrowRight size={12} />
          </Link>
        </>,
        { kind: 'success', duration: 6000 },
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入本地牌库失败');
    } finally {
      setImporting(false);
    }
  };

  const allIssues: string[] = [];
  result?.boards.forEach((b) => {
    b.issues.forEach((issue) => allIssues.push(result.boards.length > 1 ? `第 ${b.boardNo} 副：${issue}` : issue));
  });

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[rgba(10,16,13,0.58)] backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shot-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !importing) onClose();
      }}
    >
      <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-[var(--shadow-float)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <div className="eyebrow inline-flex items-center gap-1.5">
              <ImageUp size={13} /> 截图识别
              <span className="group/help relative ml-0.5 inline-flex">
                <button
                  type="button"
                  data-no-tooltip
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted transition-colors hover:text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
                  aria-label="截图识别说明"
                  aria-describedby="shot-help-tip"
                  title="截图识别说明"
                >
                  <CircleHelp size={13} />
                </button>
                <span
                  id="shot-help-tip"
                  role="tooltip"
                  className="pointer-events-none absolute left-[-56px] top-full z-10 mt-2 w-60 rounded-xl border border-line bg-surface px-3 py-2 text-[11.5px] font-normal leading-relaxed text-ink-2 opacity-0 shadow-[var(--shadow-float)] transition-opacity duration-150 group-hover/help:opacity-100 group-focus-within/help:opacity-100"
                >
                  内置视觉模型有免费额度限制（按访问频率限流）。如果识别失败或提示额度已用完，可展开下方「模型设置」，填入你自己的视觉模型 API Key 继续识别。
                </span>
              </span>
            </div>
            <h2 id="shot-title" className="mt-1 font-display text-[22px] font-bold leading-tight tracking-tight text-ink">
              上传牌局截图，识别并导入牌库
            </h2>
          </div>
          <button type="button" className="btn-icon shrink-0" onClick={onClose} disabled={busy || importing} aria-label="关闭" title="关闭">
            <X size={17} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <p className="text-[13px] leading-relaxed text-ink-2">
            把桥牌截图（四家手牌图、带定约和结果的结果页、带叫牌的牌局页）拖进来，或直接按{' '}
            <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">Ctrl / ⌘ + V</kbd>{' '}
            粘贴。识别完成后会生成可编辑的 PBN，确认无误即可导入本地牌库。
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) void loadImageFile(file);
            }}
            className={`mt-4 rounded-2xl border-2 border-dashed transition-colors ${
              dragActive ? 'border-gold bg-gold-soft/50' : 'border-line bg-surface-2/40 hover:border-line-strong'
            }`}
          >
            {image ? (
              <div className="flex flex-col items-center gap-3 p-3">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="group/preview relative inline-flex max-w-full cursor-zoom-in items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                  title="点击放大预览截图"
                  aria-label="放大预览截图"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image}
                    alt="待识别的牌局截图预览"
                    className="max-h-60 w-auto max-w-full rounded-xl border border-line bg-white object-contain shadow-sm transition-opacity group-hover/preview:opacity-90"
                  />
                  <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white opacity-0 transition-opacity group-hover/preview:opacity-100">
                    点击放大
                  </span>
                </button>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button type="button" className="btn btn-sm btn-surface" onClick={() => fileInputRef.current?.click()} disabled={busy}>
                    <RefreshCw size={13} /> 更换截图
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setImage(null);
                      setResult(null);
                      setPbnDraft('');
                      setError(null);
                      setImported(null);
                    }}
                    disabled={busy}
                  >
                    移除
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center px-4 py-9 text-center"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <ImageUp size={20} />
                </span>
                <span className="mt-3 text-[14px] font-medium text-ink">点击选择截图 / 拖到此处 / 直接粘贴</span>
                <span className="mt-1 text-[12px] text-muted">支持 PNG、JPG、WebP；也可以直接粘贴剪贴板里的截图</span>
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void loadImageFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <details className="group mt-4 rounded-2xl border border-line bg-surface-2/40">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[13px] font-medium text-ink-2 [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-1.5">
                <Settings2 size={14} /> 模型设置（视觉模型 API）
                {settings.apiKey.trim() ? (
                  <span className="ml-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-normal text-success">使用自定义 Key</span>
                ) : serverVision?.builtin ? (
                  <span className="ml-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-normal text-success">
                    已启用内置{serverVision.model ? ` · ${serverVision.model}` : ''}
                  </span>
                ) : serverVision ? (
                  <span className="ml-1 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-normal text-gold">未配置</span>
                ) : (
                  <span className="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-normal text-muted">检测中…</span>
                )}
              </span>
              <span className="text-[11px] text-muted group-open:hidden">展开</span>
              <span className="hidden text-[11px] text-muted group-open:inline">收起</span>
            </summary>
            <div className="space-y-3 border-t border-line px-4 py-4">
              <p className="text-[12px] leading-relaxed text-muted">
                {serverVision?.builtin && !settings.apiKey.trim() ? (
                  <>
                    已启用内置视觉模型{serverVision.model ? `（${serverVision.model}）` : ''}，直接上传截图识别即可，无需填写。
                    下方设置仅在你想换用自己的接口时使用。
                  </>
                ) : (
                  <>
                    截图识别需要调用视觉大模型。填写任意兼容 OpenAI Chat Completions 的接口即可，例如通义千问
                    （<code className="font-mono">https://dashscope.aliyuncs.com/compatible-mode/v1</code>，模型{' '}
                    <code className="font-mono">qwen-vl-max</code>）、智谱 GLM-4V、豆包视觉模型或 OpenAI。
                  </>
                )}{' '}
                自己的 Key 只保存在当前浏览器，并随识别请求转发给对应接口，不会写入服务器数据库。
              </p>
              <div>
                <label className="label" htmlFor="vision-base-url">
                  接口地址（Base URL）
                </label>
                <input
                  id="vision-base-url"
                  className="input font-mono text-[12px]"
                  value={settings.baseUrl}
                  onChange={(e) => setSettings((s) => ({ ...s, baseUrl: e.target.value }))}
                  placeholder={DEFAULT_BASE_URL}
                  spellCheck={false}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="vision-model">
                    模型名
                  </label>
                  <input
                    id="vision-model"
                    className="input font-mono text-[12px]"
                    value={settings.model}
                    onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}
                    placeholder="gpt-4o-mini / qwen-vl-max"
                    spellCheck={false}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="vision-api-key">
                    <KeyRound size={11} className="mr-1 inline" />
                    API Key
                  </label>
                  <input
                    id="vision-api-key"
                    type="password"
                    className="input font-mono text-[12px]"
                    value={settings.apiKey}
                    onChange={(e) => setSettings((s) => ({ ...s, apiKey: e.target.value }))}
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>
            </div>
          </details>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-danger">
              <TriangleAlert size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy || importing}>
              取消
            </button>
            <button type="button" className="btn btn-primary" onClick={recognize} disabled={busy || !image}>
              {busy ? <LoaderCircle size={15} className="animate-spin-slow" /> : <Sparkles size={15} />}
              {busy ? '正在识别牌局…' : result ? '重新识别' : '开始识别'}
            </button>
          </div>

          {result && (
            <div ref={resultRef} className="mt-5 scroll-mt-2 space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-[17px] font-bold text-ink">识别结果</h3>
                <span className="text-[11.5px] text-muted">
                  {result.model} · {result.ms} ms · 共 {result.boards.length} 副
                </span>
              </div>

              {result.boards.map((b) => (
                <div key={b.boardNo} className="rounded-2xl border border-line bg-surface-2/50 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                    <span className="font-display text-[15px] font-bold text-ink">第 {b.boardNo} 副</span>
                    <span className="text-ink-2">
                      发牌 <strong className="text-ink">{SEAT_LABEL[b.dealer] ?? b.dealer}</strong>
                    </span>
                    <span className="text-ink-2">
                      局况 <strong className="text-ink">{VUL_LABEL[b.vulnerable]}</strong>
                    </span>
                    <span className="text-ink-2">
                      定约 <strong className="text-ink">{b.contract ?? '未识别'}</strong>
                      {b.declarer ? ` · 庄家 ${SEAT_LABEL[b.declarer] ?? b.declarer}` : ''}
                    </span>
                    {b.result !== null && (
                      <span className="text-ink-2">
                        结果 <strong className="text-ink">{b.result} 墩</strong>
                      </span>
                    )}
                    {b.auctionIncluded && <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] text-primary">含叫牌</span>}
                    <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] text-ink-2">
                      置信度 {CONFIDENCE_LABEL[b.confidence] ?? b.confidence}
                    </span>
                  </div>
                  {b.notes && <p className="mt-2 text-[12px] leading-relaxed text-ink-2">模型备注：{b.notes}</p>}
                </div>
              ))}

              {allIssues.length > 0 && (
                <div className="rounded-xl border border-gold/30 bg-gold-soft/40 px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
                  <div className="mb-1 flex items-center gap-1.5 font-semibold text-ink">
                    <TriangleAlert size={13} className="text-gold" /> 需要注意
                  </div>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {allIssues.map((issue, i) => (
                      <li key={`${i}-${issue}`}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}

              {pbnDraft.trim() ? (
                <>
                  <div>
                    <label className="label" htmlFor="shot-pbn">
                      生成的 PBN（可直接修改，确认后再导入）
                    </label>
                    <textarea
                      id="shot-pbn"
                      value={pbnDraft}
                      onChange={(e) => {
                        setPbnDraft(e.target.value);
                        setImported(null);
                      }}
                      rows={12}
                      spellCheck={false}
                      className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink focus:border-gold focus:outline-none"
                    />
                  </div>

                  {importError && (
                    <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
                      <TriangleAlert size={15} className="mt-0.5 shrink-0" />
                      <span>{importError}</span>
                    </div>
                  )}

                  {imported ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-success/25 bg-success-soft/40 px-3.5 py-2.5 text-[12.5px] text-ink">
                      <CircleCheck size={14} className="shrink-0 text-success" />
                      <span className="min-w-0">
                        已导入「{imported.title}」· {imported.boards} 副牌
                      </span>
                      <Link href={`/local/${imported.collectionId}`} className="link-quiet ml-auto inline-flex items-center gap-0.5 font-medium" onClick={onClose}>
                        打开牌局 <ArrowRight size={12} />
                      </Link>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
                        继续导入其他牌局
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className="mr-auto text-[11.5px] text-muted">导入后保存在当前浏览器本地牌库，可随时编辑、分析和投屏。</span>
                      <button type="button" className="btn btn-primary" onClick={doImport} disabled={importing}>
                        {importing ? <LoaderCircle size={15} className="animate-spin-slow" /> : <Upload size={15} />}
                        {importing ? '正在导入…' : '导入到本地牌库'}
                      </button>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {previewOpen && image && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="截图大图预览"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
        >
          <button
            type="button"
            className="fixed right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            onClick={() => setPreviewOpen(false)}
            aria-label="关闭图片预览"
            title="关闭图片预览（Esc）"
          >
            <X size={18} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image}
            alt="牌局截图大图预览"
            className="max-h-[92vh] max-w-[94vw] rounded-xl bg-white object-contain shadow-2xl"
          />
        </div>
      )}

      <ToastViewport toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
