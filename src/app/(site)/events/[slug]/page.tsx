import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronRight, ExternalLink, Inbox, MapPin, Play, Trophy } from 'lucide-react';
import { accentStyle } from '@/components/collection-card';
import { canViewCollection } from '@/lib/server/access';
import { getViewer } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { getCollectionDetail } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

interface EventPageProps {
  params: Promise<{ slug: string }>;
}

/** 判断牌集是否可访问：权限规则 + 兼容“公开空间里的空牌集（如默认牌集）显示空状态页” */
async function loadVisibleCollection(slug: string) {
  ensureSeeded();
  const viewer = await getViewer();
  const detail = getCollectionDetail(slug, { includePrivate: true });
  if (!detail) return null;
  const allowed =
    canViewCollection(detail, viewer) ||
    (!detail.isPersonal && detail.boardCount === 0 && detail.spacePublic);
  return allowed ? { detail, viewer } : null;
}

export async function generateMetadata({ params }: EventPageProps): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadVisibleCollection(slug);
  if (!loaded) return { title: '赛事不存在' };
  const { detail } = loaded;
  return { title: detail.title, description: detail.isPublic ? detail.description || detail.subtitle : undefined };
}

export default async function EventDetailPage({ params }: EventPageProps) {
  const { slug } = await params;
  const loaded = await loadVisibleCollection(slug);
  if (!loaded) notFound();
  const { detail, viewer } = loaded;

  const accent = accentStyle(detail.accent);
  const firstRound = detail.stages.flatMap((s) => s.rounds)[0] ?? null;
  const dateText = detail.startDate
    ? detail.endDate && detail.endDate !== detail.startDate
      ? `${detail.startDate} — ${detail.endDate}`
      : detail.startDate
    : '';

  return (
    <div className="container-page py-8 lg:py-10">
      <nav className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-muted">
        <Link href="/events" className="inline-flex shrink-0 items-center gap-1 hover:text-ink">
          <ArrowLeft size={14} /> 赛事存档
        </Link>
        <ChevronRight size={13} className="shrink-0 opacity-60" />
        <span className="truncate text-ink-2">{detail.title}</span>
      </nav>

      {/* 赛事头部 */}
      <header
        className="relative mt-5 overflow-hidden rounded-[28px] px-6 py-8 shadow-[var(--shadow-card)] sm:px-9 sm:py-10"
        style={{ background: `linear-gradient(135deg, ${accent.from} 0%, ${accent.to} 100%)`, color: accent.ink }}
      >
        <div aria-hidden className="pointer-events-none absolute -right-6 -top-10 select-none font-display text-[260px] leading-none opacity-[0.1]">
          ♠
        </div>
        <div aria-hidden className="pointer-events-none absolute -bottom-16 right-40 select-none text-[190px] leading-none opacity-[0.06]">
          ♥
        </div>
        <div className="relative max-w-3xl">
          <div className="inline-flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[0.14em]" style={{ background: 'rgba(255,255,255,0.15)' }}>
              <Trophy size={12} /> {detail.kind === 'event' ? '赛事存档' : detail.kind === 'teaching' ? '教学牌例' : '牌集'}
            </span>
            {detail.location && (
              <span className="inline-flex items-center gap-1 text-[12px] opacity-85">
                <MapPin size={12} /> {detail.location}
              </span>
            )}
            {dateText && (
              <span className="inline-flex items-center gap-1 text-[12px] opacity-85">
                <CalendarDays size={12} /> {dateText}
              </span>
            )}
          </div>
          <h1 className="mt-4 font-display text-[36px] font-bold leading-[1.1] tracking-tight sm:text-[46px]">{detail.title}</h1>
          {detail.isPublic && detail.subtitle && <p className="mt-2 text-[14.5px] opacity-85">{detail.subtitle}</p>}
          {detail.isPublic && detail.description && (
            <p className="mt-4 max-w-2xl text-[14px] leading-relaxed opacity-90">{detail.description}</p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-3">
            <div>
              <div className="text-[11px] uppercase tracking-[0.16em] opacity-70">牌局记录</div>
              <div className="font-display text-[26px] font-bold leading-tight">{detail.boardCount.toLocaleString('en-US')}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.16em] opacity-70">轮次</div>
              <div className="font-display text-[26px] font-bold leading-tight">{detail.roundCount}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.16em] opacity-70">阶段</div>
              <div className="font-display text-[26px] font-bold leading-tight">{detail.stageCount}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {firstRound && (
                <Link
                  href={`/rounds/${firstRound.id}`}
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-semibold transition-transform hover:-translate-y-0.5"
                  style={{ background: accent.ink, color: accent.to }}
                >
                  <Play size={14} /> 从第一轮开始
                </Link>
              )}
              {detail.sourceUrl && (
                <a
                  href={detail.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[13px] font-medium opacity-90 transition-colors hover:opacity-100"
                  style={{ borderColor: 'rgba(255,255,255,0.35)' }}
                >
                  数据来源 <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 阶段与轮次 */}
      {detail.boardCount === 0 || detail.stages.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line bg-surface/70 px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
            <Inbox size={22} />
          </div>
          <div className="mt-4 text-[15.5px] font-semibold text-ink">这个牌集还没有牌局</div>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">
            导入 PBN 牌局后，这里会显示阶段、轮次，以及每一副牌的双明手分析与实战复盘。
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Link href="/events" className="btn btn-sm btn-surface">
              <ArrowLeft size={14} /> 返回赛事存档
            </Link>
            {!detail.isPublic && viewer.isAdmin && (
              <Link href="/admin" className="btn btn-sm btn-primary">
                去管理后台导入 <ArrowRight size={14} />
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-10 space-y-8">
          {detail.stages.map((stage, si) => (
            <section key={stage.id}>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft font-display text-[15px] font-bold text-primary">
                    {si + 1}
                  </span>
                  <div>
                    <h2 className="font-display text-[24px] font-bold leading-tight tracking-tight text-ink">{stage.title}</h2>
                    {stage.description && <p className="mt-0.5 text-[13px] text-muted">{stage.description}</p>}
                  </div>
                </div>
                <span className="text-[12.5px] text-muted">{stage.rounds.length} 个轮次</span>
              </div>

              {stage.rounds.length === 0 ? (
                <p className="mt-4 text-[13px] text-muted">该阶段暂未导入牌局。</p>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {stage.rounds.map((round) => (
                    <Link
                      key={round.id}
                      href={`/rounds/${round.id}`}
                      className="group card flex items-center gap-3 px-4 py-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/50 hover:shadow-[var(--shadow-float)]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-ink">
                        <Play size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14.5px] font-semibold text-ink">{round.title}</div>
                        <div className="mt-0.5 truncate text-[12px] text-muted">
                          {round.subtitle ? `${round.subtitle} · ` : ''}
                          {round.boardCount} 条记录
                        </div>
                      </div>
                      <ArrowRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
                    </Link>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
