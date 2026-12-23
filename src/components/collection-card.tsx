import Link from 'next/link';
import { ArrowRight, CalendarDays, MapPin } from 'lucide-react';
import type { CollectionSummary } from '@/lib/server/queries';

const ACCENT_STYLES: Record<string, { from: string; to: string; ink: string }> = {
  emerald: { from: '#17604a', to: '#072a1f', ink: '#f4eedc' },
  amber: { from: '#8d5c1d', to: '#3d2608', ink: '#fcf4e2' },
  blue: { from: '#21446e', to: '#0d1e35', ink: '#eef3fa' },
  crimson: { from: '#7d2b2b', to: '#3a1212', ink: '#fbf0ec' },
};

const KIND_LABEL: Record<string, string> = {
  event: '赛事存档',
  set: '牌集',
  teaching: '教学牌例',
};

export function accentStyle(accent: string) {
  return ACCENT_STYLES[accent] ?? ACCENT_STYLES.emerald!;
}

export function CollectionCard({ collection }: { collection: CollectionSummary }) {
  const accent = accentStyle(collection.accent);
  const kind = collection.category || KIND_LABEL[collection.kind] || '牌集';
  const dateText = collection.startDate
    ? collection.endDate && collection.endDate !== collection.startDate
      ? `${collection.startDate} — ${collection.endDate}`
      : collection.startDate
    : '';

  return (
    <Link
      href={`/events/${collection.slug}`}
      className="group card flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-float)]"
    >
      <div className="relative overflow-hidden px-5 pb-5 pt-4" style={{ background: `linear-gradient(135deg, ${accent.from} 0%, ${accent.to} 100%)`, color: accent.ink }}>
        <div
          aria-hidden
          className="pointer-events-none absolute -right-3 -top-5 select-none font-display text-[120px] leading-none opacity-[0.13]"
          style={{ color: accent.ink }}
        >
          ♠
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-10 right-16 select-none font-serif text-[86px] leading-none opacity-[0.07]"
          style={{ color: accent.ink }}
        >
          ♥
        </div>
        <div className="relative flex items-center gap-2">
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.12em]"
            style={{ background: 'rgba(255,255,255,0.14)', color: accent.ink }}
          >
            {kind}
          </span>
          {collection.location && (
            <span className="inline-flex items-center gap-1 text-[11.5px] opacity-80">
              <MapPin size={12} /> {collection.location}
            </span>
          )}
        </div>
        <h3 className="relative mt-3 font-display text-[26px] font-bold leading-tight tracking-tight">{collection.title}</h3>
        {collection.subtitle && <p className="relative mt-1.5 line-clamp-1 text-[12.5px] opacity-80">{collection.subtitle}</p>}
        <div className="relative mt-4 flex items-center gap-4 text-[12px] opacity-90">
          <span>
            <strong className="font-display text-[17px] font-bold">{collection.boardCount.toLocaleString()}</strong> 条记录
          </span>
          <span>
            <strong className="font-display text-[17px] font-bold">{collection.roundCount}</strong> 轮
          </span>
          {dateText && (
            <span className="ml-auto inline-flex items-center gap-1 opacity-80">
              <CalendarDays size={12} /> {dateText}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 py-4">
        <p className="line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">{collection.description || '点击查看该牌集的轮次与牌局。'}</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-[11.5px] text-muted">
            {collection.stageCount} 个阶段 · {collection.roundCount} 个轮次
          </span>
          <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary transition-transform duration-300 group-hover:translate-x-0.5">
            进入牌集 <ArrowRight size={14} />
          </span>
        </div>
      </div>
    </Link>
  );
}
