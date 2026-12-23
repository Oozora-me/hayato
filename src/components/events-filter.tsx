'use client';

import { useMemo, useState } from 'react';
import { Filter } from 'lucide-react';
import { CollectionCard } from '@/components/collection-card';
import type { CollectionSummary } from '@/lib/server/queries';

const ORDER = ['经典赛事', '线下牌局', '教学牌例', '个人牌集'];

function categoryOf(c: CollectionSummary): string {
  return c.category || (c.kind === 'teaching' ? '教学牌例' : c.kind === 'set' ? '个人牌集' : '经典赛事');
}

export function EventsFilter({ collections }: { collections: CollectionSummary[] }) {
  const [active, setActive] = useState<string>('全部');

  const categories = useMemo(() => {
    const present = new Set(collections.map(categoryOf));
    const ordered = ORDER.filter((c) => present.has(c));
    for (const c of present) if (!ordered.includes(c)) ordered.push(c);
    return ordered;
  }, [collections]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of collections) {
      const key = categoryOf(c);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [collections]);

  const filtered = active === '全部' ? collections : collections.filter((c) => categoryOf(c) === active);

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 inline-flex items-center gap-1 text-[12px] text-muted">
          <Filter size={12} /> 分类
        </span>
        {['全部', ...categories].map((cat) => {
          const isActive = active === cat;
          const count = cat === '全部' ? collections.length : (counts.get(cat) ?? 0);
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActive(cat)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                isActive
                  ? 'border-primary bg-primary text-primary-ink shadow-sm'
                  : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
              }`}
            >
              {cat}
              <span className={`text-[11px] tnum ${isActive ? 'opacity-75' : 'text-muted'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line px-6 py-14 text-center text-[13.5px] text-muted">
          这个分类下还没有牌集
        </div>
      ) : (
        <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => (
            <CollectionCard key={c.id} collection={c} />
          ))}
        </div>
      )}
    </>
  );
}
