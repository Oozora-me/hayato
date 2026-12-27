import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, ChevronRight, Download, Table2 } from 'lucide-react';
import { DENOM_LABEL, VULNERABILITY_TEXT } from '@/lib/core/auction';
import { formatNsScore, resultDeltaLabel, scoreDiffToImps } from '@/lib/core/scoring';
import type { Denom } from '@/lib/core/types';
import { displayStageTitle, roomLabel } from '@/components/board/types';
import type { BoardSummary } from '@/lib/server/boards';
import { getViewer } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { getRoundDetail, groupBoards, naturalTableCompare } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

interface RoundPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ table?: string }>;
}

function contractLevelOf(contract: string): number | null {
  const m = /^([1-7])(NT|S|H|D|C)/.exec(contract);
  return m ? Number(m[1]) : null;
}

function ContractText({ contract }: { contract: string }) {
  if (!contract) return <span className="text-muted">—</span>;
  if (/^pass$/i.test(contract)) return <span className="text-muted">Pass Out</span>;
  const m = /^([1-7])(NT|S|H|D|C)(XX|X)?$/.exec(contract);
  if (!m) return <span>{contract}</span>;
  const [, level, denom, dbl] = m;
  const color = denom === 'S' || denom === 'C' ? 'text-suit-black' : denom === 'NT' ? 'text-primary' : 'text-suit-red';
  return (
    <span className="inline-flex items-baseline gap-0.5 font-bold">
      {level}
      <span className={color}>{DENOM_LABEL[denom as Denom]}</span>
      {dbl && <span className="text-danger">{dbl}</span>}
    </span>
  );
}

function roomBadgeClass(room: string): string {
  const r = room.toLowerCase();
  if (r === 'open') return 'bg-primary-soft text-primary';
  if (r === 'closed') return 'bg-gold-soft text-gold';
  return 'bg-surface-2 text-muted';
}

function impInfoFor(variants: BoardSummary[]): string | null {
  const open = variants.find((v) => /open/i.test(v.room));
  const closed = variants.find((v) => /closed/i.test(v.room));
  if (!open || !closed || open.nsScore === null || closed.nsScore === null) return null;
  const diff = open.nsScore - closed.nsScore;
  if (diff === 0) return '开闭室同分 · 0 IMP';
  const imps = scoreDiffToImps(Math.abs(diff));
  return `开室较闭室 ${diff > 0 ? '+' : ''}${diff} → NS ${diff > 0 ? '+' : '-'}${imps} IMP`;
}

export async function generateMetadata({ params }: RoundPageProps) {
  const { id } = await params;
  const roundId = Number(id);
  if (!Number.isFinite(roundId)) return { title: '轮次' };
  ensureSeeded();
  const detail = getRoundDetail(roundId);
  if (!detail) return { title: '轮次不存在' };
  return { title: `${detail.collection.title} · ${detail.round.title}` };
}

export default async function RoundPage({ params, searchParams }: RoundPageProps) {
  const { id } = await params;
  const { table } = await searchParams;
  const roundId = Number(id);
  if (!Number.isFinite(roundId) || roundId <= 0) notFound();

  ensureSeeded();
  const viewer = await getViewer();
  const detail = getRoundDetail(roundId, { viewer });
  if (!detail) notFound();

  const { round, collection, boards } = detail;
  const stageTitle = displayStageTitle(detail.stageTitle, round.title);
  const tableOptions = [...new Set(boards.map((b) => b.tableNo))].sort(naturalTableCompare);
  const activeTable = table !== undefined && tableOptions.includes(table) ? table : (tableOptions[0] ?? '');
  const scoped = boards.filter((b) => b.tableNo === activeTable);
  const groups = groupBoards(scoped);
  const hasPlayCount = scoped.filter((b) => b.hasPlay).length;

  return (
    <div className="container-page py-8 lg:py-10">
      <nav className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-muted">
        <Link href="/events" className="inline-flex shrink-0 items-center gap-1 hover:text-ink">
          <ArrowLeft size={14} /> 赛事存档
        </Link>
        <ChevronRight size={13} className="shrink-0 opacity-60" />
        <Link href={`/events/${collection.slug}`} className="truncate hover:text-ink">
          {collection.title}
        </Link>
        {stageTitle && (
          <>
            <ChevronRight size={13} className="shrink-0 opacity-60" />
            <span className="whitespace-nowrap">{stageTitle}</span>
          </>
        )}
        <ChevronRight size={13} className="shrink-0 opacity-60" />
        <span className="truncate text-ink-2">{round.title}</span>
      </nav>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[34px] font-bold leading-tight tracking-tight text-ink sm:text-[40px]">{round.title}</h1>
          <p className="mt-2 text-[13.5px] text-muted">
            {stageTitle ? `${stageTitle} · ` : ''}
            {round.subtitle ? `${round.subtitle} · ` : ''}
            {groups.length} 副牌 · {scoped.length} 条开闭室记录 · {hasPlayCount} 条含出牌过程
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/export?round=${round.id}`} className="btn btn-sm btn-surface" title="导出本轮全部牌局的 PBN 文件">
            <Download size={14} /> 导出本轮 PBN
          </a>
          {groups[0] && (
            <Link
              href={`/boards/${groups[0].variants[0]!.id}${activeTable ? `?table=${encodeURIComponent(activeTable)}` : ''}`}
              className="btn btn-sm btn-primary"
            >
              从第 1 副开始 <ArrowRight size={14} />
            </Link>
          )}
        </div>
      </div>

      {tableOptions.length > 1 && (
        <div className="mt-6 flex flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 py-2.5">
          <span className="mr-1 inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">
            <Table2 size={13} /> 牌桌
          </span>
          {tableOptions.map((t) => {
            const active = t === activeTable;
            return (
              <Link
                key={t || 'none'}
                href={`/rounds/${round.id}${t ? `?table=${encodeURIComponent(t)}` : ''}`}
                scroll={false}
                className={`rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                  active ? 'bg-primary text-primary-ink shadow-sm' : 'text-ink-2 hover:bg-surface-2'
                }`}
              >
                {t ? `第 ${t} 桌` : '未分桌'}
              </Link>
            );
          })}
          {activeTable && (
            <span className="ml-auto text-[11.5px] text-muted">当前仅显示该牌桌的开室 / 闭室记录</span>
          )}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line px-6 py-16 text-center text-[14px] text-muted">
          这一轮还没有牌局记录。
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => {
            const first = g.variants[0];
            const impInfo = impInfoFor(g.variants);
            return (
              <div key={`${g.boardNo}-${first?.id ?? 0}`} className="card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/55 px-4 py-2.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-display text-[19px] font-bold leading-none text-ink">{g.boardNo > 0 ? `第 ${g.boardNo} 副` : '未编号'}</span>
                    {first && (
                      <span className="text-[11.5px] text-muted">
                        发牌 {first.dealer} · {VULNERABILITY_TEXT[first.vulnerable]}
                      </span>
                    )}
                  </div>
                  {impInfo && (
                    <span className="shrink-0 rounded-full bg-gold-soft px-2 py-0.5 text-[11px] font-semibold text-gold tnum" title="以闭室 NS 得分为基准，比较开室结果（NS 视角）">
                      {impInfo}
                    </span>
                  )}
                </div>
                <div className="divide-y divide-line/70">
                  {g.variants.map((v) => (
                    <Link
                      key={v.id}
                      href={`/boards/${v.id}${activeTable ? `?table=${encodeURIComponent(activeTable)}` : ''}`}
                      className="row-hover group flex items-center gap-2.5 px-4 py-3 hover:bg-surface-2/60"
                    >
                      <span className={`w-11 shrink-0 rounded-md px-1 py-1 text-center text-[11.5px] font-semibold ${roomBadgeClass(v.room)}`}>
                        {roomLabel(v.room) || '记录'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2 text-[14.5px]">
                          <span className="text-ink">
                            <ContractText contract={v.contract} />
                          </span>
                          {v.declarer && <span className="text-[12px] text-muted">庄家 {v.declarer}</span>}
                          {v.result !== null && (
                            <span className="text-[12.5px] text-ink-2 tnum" title={`${v.result} 墩`}>
                              {contractLevelOf(v.contract) ? resultDeltaLabel(contractLevelOf(v.contract)!, v.result) : `${v.result} 墩`}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] text-muted">
                          NS {v.nsNames || '—'} · EW {v.ewNames || '—'}
                        </div>
                        {v.boardTags && v.boardTags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {v.boardTags.map((t) => (
                              <span
                                key={t.slug}
                                className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10.5px] font-medium text-primary"
                                title={t.description || t.name}
                                data-round-board-tag={t.slug}
                              >
                                {t.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className={`shrink-0 text-[13px] font-semibold tnum ${v.nsScore === null ? 'text-muted' : 'text-ink'}`}>
                        {v.nsScore !== null ? formatNsScore(v.nsScore) : '—'}
                      </span>
                      <ArrowRight size={14} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
