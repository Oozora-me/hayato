import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, LayoutGrid, Tag as TagIcon, X } from 'lucide-react';
import { getViewer } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { searchBoardsByTags, type TagSearchTag } from '@/lib/server/tag-search';
import { formatNsScore } from '@/lib/core/scoring';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '按标签找牌例',
  description: '按「无将后续进程、单套牌叫牌、多套牌叫牌、坐庄、首攻、防守」等标签检索已打标的牌例。',
};

interface TagSearchPageProps {
  searchParams: Promise<{ tags?: string | string[]; tag?: string | string[] }>;
}

function parseSlugs(raw: string | string[] | undefined): string[] {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return [
    ...new Set(
      list
        .flatMap((s) => s.split(','))
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

function tagsHref(slugs: string[]): string {
  return slugs.length > 0 ? `/tags?tags=${slugs.map(encodeURIComponent).join(',')}` : '/tags';
}

function contractLabel(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return '—';
  if (/^pass$/i.test(text)) return 'Pass Out';
  const m = /^([1-7])(NT|S|H|D|C)(XX|X)?$/i.exec(text);
  if (!m) return text;
  const denom = m[2].toUpperCase();
  const sym = denom === 'NT' ? 'NT' : denom === 'S' ? '♠' : denom === 'H' ? '♥' : denom === 'D' ? '♦' : '♣';
  return `${m[1]}${sym}${m[3] ?? ''}`;
}

function roomLabel(room: string): string {
  const r = room.trim().toLowerCase();
  if (r === 'open') return '开室';
  if (r === 'closed') return '闭室';
  return room || '记录';
}

export default async function TagSearchPage({ searchParams }: TagSearchPageProps) {
  ensureSeeded();
  const params = await searchParams;
  const viewer = await getViewer();
  const requested = [...parseSlugs(params.tags), ...parseSlugs(params.tag)];
  const result = searchBoardsByTags({ tagSlugs: requested, viewer });
  const selected = result.selected;

  const groups = new Map<string, TagSearchTag[]>();
  for (const tag of result.tags) {
    const list = groups.get(tag.category) ?? [];
    list.push(tag);
    groups.set(tag.category, list);
  }

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow inline-flex items-center gap-1.5">
            <TagIcon size={13} /> 牌例标签
          </div>
          <h1 className="mt-1 font-display text-[32px] font-bold leading-tight tracking-tight text-ink sm:text-[38px]">按标签找牌例</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            点击标签筛选带有该典型特征的牌例；选择多个标签时，只显示同时包含全部所选标签的牌例。检索范围仅包含你有权限查看的牌集。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <span className="chip">{result.taggedTotal} 副已打标牌局</span>
          {selected.length > 0 && (
            <Link href="/tags" className="btn btn-sm btn-surface">
              <X size={13} /> 清空筛选
            </Link>
          )}
        </div>
      </div>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-4 sm:p-5" data-tag-filter>
        {result.tags.length === 0 ? (
          <p className="text-[13px] text-muted">标签目录为空，请先让管理员在后台「牌例标签」中创建标签。</p>
        ) : (
          <div className="space-y-3">
            {[...groups.entries()].map(([category, list]) => (
              <div key={category} className="flex flex-wrap items-center gap-2">
                <span className="w-14 shrink-0 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">{category}</span>
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  {list.map((tag) => {
                    const active = selected.includes(tag.slug);
                    const next = active ? selected.filter((s) => s !== tag.slug) : [...selected, tag.slug];
                    const sortedNext = result.tags.filter((t) => next.includes(t.slug)).map((t) => t.slug);
                    return (
                      <Link
                        key={tag.slug}
                        href={tagsHref(sortedNext)}
                        scroll={false}
                        data-tag-chip={tag.slug}
                        data-active={active ? 'true' : 'false'}
                        title={tag.description || `查看带「${tag.name}」标签的牌例`}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                          active
                            ? 'border-primary bg-primary text-primary-ink shadow-sm'
                            : tag.visibleBoardCount > 0
                              ? 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                              : 'border-line/70 bg-surface-2/40 text-muted hover:border-line-strong hover:text-ink-2'
                        }`}
                      >
                        {tag.name}
                        <span className={`text-[11px] tnum ${active ? 'opacity-75' : 'text-muted'}`}>{tag.visibleBoardCount}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {selected.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-3 text-[12px] text-muted">
            <span>已选 {selected.length} 个标签（需同时满足）：</span>
            {result.tags
              .filter((t) => selected.includes(t.slug))
              .map((t) => (
                <span key={t.slug} className="rounded-full bg-primary-soft px-2 py-0.5 text-[11.5px] font-medium text-primary">
                  {t.name}
                </span>
              ))}
          </div>
        )}
      </section>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[13px] text-muted">
          <LayoutGrid size={14} />
          {selected.length > 0 ? (
            <span>
              找到 <strong className="font-semibold text-ink tnum">{result.total}</strong> 副同时包含所选标签的牌例
            </span>
          ) : (
            <span>
              共 <strong className="font-semibold text-ink tnum">{result.total}</strong> 副已打标牌例
            </span>
          )}
        </div>
        {result.total > result.boards.length && (
          <span className="text-[12px] text-muted">
            仅显示前 {result.boards.length} 副，可继续选择更多标签缩小范围
          </span>
        )}
      </div>

      {result.boards.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-line bg-surface/60 px-6 py-16 text-center" data-tag-empty>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
            <TagIcon size={22} />
          </span>
          <div className="mt-4 text-[15px] font-semibold text-ink">
            {selected.length > 0 ? '没有同时包含所选标签的牌例' : '还没有已打标的牌例'}
          </div>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">
            {selected.length > 0
              ? '可以取消部分标签后再试；标签之间是「同时满足」的关系。'
              : '在牌局工作台点击顶部「打标签」为典型牌例打标后，就能在这里按标签检索。'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {selected.length > 0 && (
              <Link href="/tags" className="btn btn-sm btn-surface">
                <X size={14} /> 清空筛选
              </Link>
            )}
            <Link href="/events" className="btn btn-sm btn-surface">
              浏览赛事存档 <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-tag-results>
          {result.boards.map((item) => {
            const b = item.board;
            return (
              <Link
                key={b.id}
                href={`/boards/${b.id}`}
                data-tag-search-board={b.id}
                className="card group flex flex-col gap-3 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/50 hover:shadow-[var(--shadow-float)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-medium text-muted" title={item.collectionTitle}>
                      {item.collectionTitle}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] font-semibold text-ink" title={item.roundTitle || '未分轮次'}>
                      {item.roundTitle || '未分轮次'} · {b.boardNo > 0 ? `第 ${b.boardNo} 副` : '未编号'}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2">
                    {roomLabel(b.room)}
                    {b.tableNo ? ` · ${b.tableNo} 桌` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-[22px] font-bold leading-none text-ink">{contractLabel(b.contract)}</span>
                  {b.declarer && <span className="text-[12px] text-muted">庄家 {b.declarer}</span>}
                  {b.result !== null && <span className="text-[12px] text-muted tnum">{b.result} 墩</span>}
                  <span className="ml-auto text-[13px] font-semibold text-ink-2 tnum">
                    {b.nsScore !== null ? formatNsScore(b.nsScore) : '—'}
                  </span>
                </div>

                <div className="truncate text-[11.5px] text-muted">
                  NS {b.nsNames || '—'} · EW {b.ewNames || '—'}
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-3">
                  {item.tags.map((t) => (
                    <span
                      key={t.slug}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        selected.includes(t.slug) ? 'bg-primary-soft text-primary' : 'bg-surface-2 text-ink-2'
                      }`}
                    >
                      {t.name}
                    </span>
                  ))}
                  <ArrowRight size={14} className="ml-auto shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
