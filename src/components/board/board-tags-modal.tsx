'use client';

import { useEffect, useState } from 'react';
import { LoaderCircle, Save, Tag, X } from 'lucide-react';
import type { BoardTagOption } from '@/lib/core/tags';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';

interface BoardTagsEditorModalProps {
  subtitle?: string;
  selected: string[];
  options: BoardTagOption[];
  onSave: (slugs: string[]) => Promise<void>;
  onClose: () => void;
}

function groupByCategory(options: BoardTagOption[]): { name: string; items: BoardTagOption[] }[] {
  const groups: { name: string; items: BoardTagOption[] }[] = [];
  for (const opt of options) {
    const name = opt.category || '通用';
    let group = groups.find((g) => g.name === name);
    if (!group) {
      group = { name, items: [] };
      groups.push(group);
    }
    group.items.push(opt);
  }
  return groups;
}

export function BoardTagsEditorModal({ subtitle, selected, options, onSave, onClose }: BoardTagsEditorModalProps) {
  useBodyScrollLock(true);
  const [draft, setDraft] = useState<string[]>(selected);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categories = groupByCategory(options);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const toggle = (slug: string) => {
    setDraft((prev) => (prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]));
    setError(null);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存标签失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-[rgba(10,16,13,0.58)] backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-tags-title"
      data-board-tags-modal
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-[var(--shadow-float)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="eyebrow inline-flex items-center gap-1.5">
              <Tag size={13} /> 牌例标签
            </div>
            <h2 id="board-tags-title" className="mt-1 font-display text-[21px] font-bold leading-tight tracking-tight text-ink">
              给这副牌打标签
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              {subtitle ? `${subtitle} · ` : ''}
              选择这副牌最典型的特征，方便后续按主题整理牌例；可多选，也可以全部取消。
            </p>
          </div>
          <button
            type="button"
            className="btn-icon shrink-0"
            onClick={onClose}
            disabled={saving}
            aria-label="关闭打标签弹窗"
            title="关闭（Esc）"
          >
            <X size={17} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {options.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
              暂无可选标签，请联系管理员在后台「牌例标签」中添加。
            </div>
          ) : (
            <div className="space-y-4">
              {categories.map((group) => (
                <div key={group.name}>
                  <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">{group.name}</div>
                  <div className="flex flex-wrap gap-2">
                    {group.items.map((opt) => {
                      const checked = draft.includes(opt.slug);
                      return (
                        <button
                          key={opt.slug}
                          type="button"
                          aria-pressed={checked}
                          title={opt.description}
                          onClick={() => toggle(opt.slug)}
                          className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                            checked
                              ? 'border-primary/40 bg-primary text-primary-ink shadow-sm'
                              : 'border-line bg-surface text-ink-2 hover:border-gold/60 hover:text-ink'
                          }`}
                        >
                          {opt.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          {error && (
            <div className="mt-4 rounded-xl border border-danger/30 bg-danger-soft/60 px-3.5 py-2.5 text-[12.5px] text-danger">
              {error}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
          <span className="text-[12px] text-muted">
            已选 <strong className="tnum text-ink-2">{draft.length}</strong> 个标签
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving || options.length === 0}>
              {saving ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Save size={14} />}
              {saving ? '保存中…' : '保存标签'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
