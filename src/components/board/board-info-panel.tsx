'use client';

import { Download, FileText, Users } from 'lucide-react';
import { formatContract } from '@/lib/core/auction';
import {
  boardNumberOf,
  matchupLabel,
  playersOf,
  resolveContract,
  resolveResult,
  resolveScore,
  roomOf,
} from '@/lib/core/board';
import { formatNsScore } from '@/lib/core/scoring';
import type { Board } from '@/lib/core/types';
import type { WorkbenchContext, WorkbenchVariant } from './types';

interface BoardInfoPanelProps {
  board: Board;
  variant: WorkbenchVariant;
  context: WorkbenchContext;
}

const SKIP_TAGS = new Set(['deal', 'auction', 'play', 'note']);

export function BoardInfoPanel({ board, variant, context }: BoardInfoPanelProps) {
  const resolved = resolveContract(board);
  const result = resolveResult(board);
  const score = resolveScore(board);
  const players = playersOf(board);
  const tags = Object.entries(board.tags)
    .filter(([key, value]) => !SKIP_TAGS.has(key.toLowerCase()) && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));

  const target = resolved.contract ? resolved.contract.level + 6 : null;
  const delta = target !== null && result.tricks !== null ? result.tricks - target : null;
  const resultText =
    resolved.passedOut
      ? '四家 Pass'
      : result.tricks === null
        ? '暂无结果'
        : delta === null
          ? `${result.tricks} 墩`
          : delta === 0
            ? `${result.tricks} 墩 · 刚好做成`
            : delta > 0
              ? `${result.tricks} 墩 · 超 ${delta} 墩`
              : `${result.tricks} 墩 · 宕 ${-delta} 墩`;

  const contractText = resolved.contract
    ? `${formatContract(resolved.contract)}${resolved.contract.denom === 'NT' ? '' : ''}`
    : resolved.passedOut
      ? 'Pass Out'
      : '—';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <Fact label="定约" value={contractText} sub={resolved.source === 'tag' ? '来自 Contract 标签' : resolved.source === 'auction' ? '由叫牌推导' : undefined} accent />
        <Fact label="庄家" value={resolved.declarer ? `${resolved.declarer}${players[resolved.declarer] ? ` · ${players[resolved.declarer]}` : ''}` : '—'} sub={resolved.declarer ? undefined : '尚无定约'} />
        <Fact
          label="结果"
          value={resultText}
          sub={result.source === 'tag' ? '来自 Result 标签' : result.source === 'play' ? '由完整出牌推算' : undefined}
        />
        <Fact
          label="NS 得分"
          value={score ? formatNsScore(score.nsScore) : '—'}
          sub={score ? (score.made ? '定约方做成' : '定约方宕牌') : undefined}
        />
      </div>

      {(players.N || players.S || players.E || players.W) && (
        <div className="rounded-2xl border border-line bg-surface-2/40 px-3.5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            <Users size={13} /> 对阵双方
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 text-[13px] sm:grid-cols-2">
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
          {matchupLabel(board) && <div className="mt-2 text-[11.5px] text-muted">第 {boardNumberOf(board) || '—'} 副 · {roomOf(board) || '未标注房间'}</div>}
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
            导出的文件为 PBN 2.1 格式，可直接导入其他桥牌软件或本站在「牌谱工作台」中的本地牌库。
          </p>
        </div>
      ) : (
        <p className="text-[11.5px] leading-relaxed text-muted">本地牌局保存在当前浏览器中，可用顶部「下载」按钮导出为 PBN 文件。</p>
      )}
    </div>
  );
}

function Fact({ label, value, sub, accent = false }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={`rounded-2xl border px-3.5 py-3 ${accent ? 'border-gold/35 bg-gold-soft/40' : 'border-line bg-surface-2/40'}`}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</div>
      <div className="mt-1 break-words font-display text-[20px] font-bold leading-tight text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-[11.5px] text-muted">{sub}</div>}
    </div>
  );
}
