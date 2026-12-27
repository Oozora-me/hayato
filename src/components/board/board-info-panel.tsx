'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Download, FileText, Tag, Users } from 'lucide-react';
import type { BoardTagOption } from '@/lib/core/tags';
import { formatContract } from '@/lib/core/auction';
import { playersOf, resolveContract, resolveResult, resolveScore } from '@/lib/core/board';
import { formatDelta } from '@/lib/core/play-line';
import { formatScore } from '@/lib/core/scoring';
import type { Board } from '@/lib/core/types';
import type { WorkbenchContext, WorkbenchVariant } from './types';

interface BoardInfoPanelProps {
  board: Board;
  variant: WorkbenchVariant;
  context: WorkbenchContext;
  /** 当前牌局已选标签 slug */
  assignedTags?: string[];
  /** 全部可选标签 */
  tagOptions?: BoardTagOption[];
  /** 是否可编辑标签 */
  canEditTags?: boolean;
  /** 打开打标签弹窗（由工作台渲染弹窗） */
  onEditTags?: () => void;
}

const SKIP_TAGS = new Set(['deal', 'auction', 'play', 'note']);
const EMPTY_TAG_LIST: string[] = [];
const EMPTY_TAG_OPTIONS: BoardTagOption[] = [];

export function BoardInfoPanel({
  board,
  variant,
  context,
  assignedTags = EMPTY_TAG_LIST,
  tagOptions = EMPTY_TAG_OPTIONS,
  canEditTags = false,
  onEditTags,
}: BoardInfoPanelProps) {
  const resolved = resolveContract(board);
  const result = resolveResult(board);
  const score = resolveScore(board);
  const players = playersOf(board);
  const tags = Object.entries(board.tags)
    .filter(([key, value]) => !SKIP_TAGS.has(key.toLowerCase()) && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));

  const target = resolved.contract ? resolved.contract.level + 6 : null;
  const delta = target !== null && result.tricks !== null ? result.tricks - target : null;
  const resultText = resolved.passedOut
    ? 'Pass'
    : result.tricks === null
      ? '—'
      : delta !== null
        ? formatDelta(delta)
        : `${result.tricks} 墩`;

  const contractText = resolved.contract ? formatContract(resolved.contract) : resolved.passedOut ? 'Pass' : '—';

  const declarer = resolved.declarer;
  const nsPoints = score ? Math.max(score.nsScore, 0) : 0;
  const ewPoints = score ? Math.max(-score.nsScore, 0) : 0;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <Fact label="定约" value={contractText} accent />
        <Fact label="庄家" value={declarer ?? '—'} title={declarer && players[declarer] ? players[declarer] : undefined} />
        <Fact
          label="结果"
          value={resultText}
          title={result.tricks !== null ? `${result.tricks} 墩` : resolved.passedOut ? '四家 Pass' : undefined}
        />
        <Fact
          label="得分"
          title={score ? `NS ${formatScore(nsPoints)} · EW ${formatScore(ewPoints)}` : undefined}
        >
          {score ? (
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 font-display text-[18px] font-bold leading-tight">
              <span className="inline-flex items-baseline gap-1">
                <span className="text-[11px] font-semibold text-primary">NS</span>
                <span className={`tnum ${nsPoints > 0 ? 'text-ink' : 'text-muted'}`}>{formatScore(nsPoints)}</span>
              </span>
              <span className="inline-flex items-baseline gap-1">
                <span className="text-[11px] font-semibold text-gold">EW</span>
                <span className={`tnum ${ewPoints > 0 ? 'text-ink' : 'text-muted'}`}>{formatScore(ewPoints)}</span>
              </span>
            </div>
          ) : (
            <div className="mt-1 font-display text-[20px] font-bold leading-tight text-muted">—</div>
          )}
        </Fact>
      </div>

      <BoardTagsSection selected={assignedTags} options={tagOptions} editable={canEditTags} onEdit={onEditTags} />

      {(players.N || players.S || players.E || players.W) && (
        <div className="rounded-2xl border border-line bg-surface-2/40 px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            <Users size={13} /> 对阵双方
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 text-[13px]">
            <div>
              <span className="mr-2 rounded-md bg-primary-soft px-1.5 py-0.5 text-[11px] font-semibold text-primary">NS</span>
              <span className="text-ink">{players.N || '北家'}</span>
              <span className="mx-1 text-muted">/</span>
              <span className="text-ink">{players.S || '南家'}</span>
            </div>
            <div>
              <span className="mr-2 rounded-md bg-gold-soft px-1.5 py-0.5 text-[11px] font-semibold text-gold">EW</span>
              <span className="text-ink">{players.E || '东家'}</span>
              <span className="mx-1 text-muted">/</span>
              <span className="text-ink">{players.W || '西家'}</span>
            </div>
          </div>
        </div>
      )}

      <div>
        <div className="eyebrow mb-2 flex items-center gap-1.5">
          <FileText size={12} /> 原始标签（{tags.length}）
        </div>
        {tags.length === 0 ? (
          <p className="text-[12.5px] text-muted">这副牌没有记录任何 PBN 标签。</p>
        ) : (
          <dl className="overflow-hidden rounded-2xl border border-line bg-surface">
            {tags.map(([key, value], i) => (
              <div key={key} className={`grid grid-cols-[110px_1fr] gap-2 px-3 py-2 text-[12.5px] ${i > 0 ? 'border-t border-line/70' : ''}`}>
                <dt className="truncate font-mono text-[11.5px] font-semibold text-muted" title={key}>
                  {key}
                </dt>
                <dd className="break-words text-ink-2">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {context.mode === 'server' ? (
        <div>
          <div className="eyebrow mb-2 flex items-center gap-1.5">
            <Download size={12} /> 导出 PBN
          </div>
          <div className="flex flex-wrap gap-1.5">
            <a href={`/api/export?board=${variant.id}`} className="btn btn-sm btn-surface">
              本副牌
            </a>
            {context.roundId ? (
              <a href={`/api/export?round=${context.roundId}`} className="btn btn-sm btn-surface">
                本轮全部牌局
              </a>
            ) : null}
            {context.collectionSlug ? (
              <a href={`/api/export?collection=${encodeURIComponent(context.collectionSlug)}`} className="btn btn-sm btn-surface">
                整个牌集
              </a>
            ) : null}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
            导出的文件为 PBN 2.1 格式，可直接导入其他桥牌软件或本站的本地牌库。
          </p>
        </div>
      ) : (
        <p className="text-[11.5px] leading-relaxed text-muted">本地牌局保存在当前浏览器中，可用顶部「下载」按钮导出为 PBN 文件。</p>
      )}
    </div>
  );
}

function Fact({
  label,
  value,
  title,
  accent = false,
  children,
}: {
  label: string;
  value?: string;
  title?: string;
  accent?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`rounded-2xl border px-3.5 py-3 ${accent ? 'border-gold/35 bg-gold-soft/40' : 'border-line bg-surface-2/40'}`}
      title={title}
    >
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</div>
      {children ?? (
        <div className="mt-1 break-words font-display text-[20px] font-bold leading-tight text-ink">{value}</div>
      )}
    </div>
  );
}

function BoardTagsSection({
  selected,
  options,
  editable,
  onEdit,
}: {
  selected: string[];
  options: BoardTagOption[];
  editable: boolean;
  onEdit?: () => void;
}) {
  const nameBySlug = new Map(options.map((o) => [o.slug, o.name]));
  return (
    <div className="rounded-2xl border border-line bg-surface-2/40 px-3.5 py-3" data-board-tags>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
          <Tag size={13} /> 牌例标签
        </div>
        {editable && onEdit && (
          <button type="button" onClick={onEdit} className="text-[11.5px] font-medium text-primary hover:underline" data-board-tags-edit>
            编辑标签
          </button>
        )}
      </div>
      {selected.length === 0 ? (
        <p className="mt-2 text-[12px] text-muted">
          {editable ? '还没有打标签，点击「编辑标签」选择这副牌的典型特征。' : '还没有打标签。'}
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {selected.map((slug) => (
            <Link
              key={slug}
              href={`/tags?tags=${encodeURIComponent(slug)}`}
              className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-0.5 text-[11.5px] font-medium text-primary transition-colors hover:border-primary/60 hover:bg-primary hover:text-primary-ink"
              title={`查看所有带「${nameBySlug.get(slug) ?? slug}」标签的牌例`}
              data-board-tag-link={slug}
            >
              {nameBySlug.get(slug) ?? slug}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
