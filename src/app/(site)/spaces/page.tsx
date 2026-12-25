import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, FolderOpen, Layers, Sparkles, Trophy, Users } from 'lucide-react';
import { ensureSeeded } from '@/lib/server/importer';
import { listSpaces, type SpaceSummary } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '空间',
  description: '按空间浏览 Hayato 的牌集：专业赛事空间、Oozora空间、合工之家空间。',
};

const SPACE_ICON: Record<string, typeof Trophy> = {
  'pro-events': Trophy,
  oozora: Sparkles,
  hegong: Users,
};

const SPACE_TONE: Record<string, string> = {
  'pro-events': 'from-[#17604a] to-[#072a1f]',
  oozora: 'from-[#8d5c1d] to-[#3d2608]',
  hegong: 'from-[#21446e] to-[#0d1e35]',
};

function SpaceCard({ space }: { space: SpaceSummary }) {
  const Icon = SPACE_ICON[space.slug] ?? Layers;
  const tone = SPACE_TONE[space.slug] ?? 'from-[#17604a] to-[#072a1f]';
  return (
    <Link
      href={`/spaces/${space.slug}`}
      className="group card flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-float)]"
    >
      <div className={`relative overflow-hidden bg-gradient-to-br ${tone} px-5 pb-5 pt-4 text-[#f4eedc]`}>
        <div aria-hidden className="pointer-events-none absolute -right-2 -top-6 select-none font-display text-[112px] leading-none opacity-[0.13]">
          ♠
        </div>
        <div className="relative flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white/12 text-[#f4eedc]">
            <Icon size={16} />
          </span>
          <span className="inline-flex items-center rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.12em]">
            {space.isPublic ? '公开空间' : '私密空间'}
          </span>
        </div>
        <h2 className="relative mt-3 font-display text-[27px] font-bold leading-tight tracking-tight">{space.title}</h2>
        {space.subtitle && <p className="relative mt-1.5 text-[12.5px] opacity-85">{space.subtitle}</p>}
        <div className="relative mt-4 flex items-center gap-4 text-[12px] opacity-90">
          <span>
            <strong className="font-display text-[17px] font-bold">{space.collectionCount}</strong> 个公开牌集
          </span>
          <span>
            <strong className="font-display text-[17px] font-bold">{space.boardCount.toLocaleString()}</strong> 条牌局
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col px-5 py-4">
        <p className="line-clamp-2 text-[13.5px] leading-relaxed text-ink-2">{space.description || '进入空间查看牌集。'}</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-[11.5px] text-muted">按空间组织牌集，后续可精细授权</span>
          <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary transition-transform duration-300 group-hover:translate-x-0.5">
            进入空间 <ArrowRight size={14} />
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function SpacesPage() {
  ensureSeeded();
  const spaces = listSpaces();

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="eyebrow">空间</div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[34px] font-bold leading-tight tracking-tight text-ink sm:text-[40px]">按空间浏览牌集</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink-2">
            每个空间像一个专题馆，下面管理各自的牌集。当前内置空间默认公开；后续开放注册后，可按空间分配成员与编辑权限。
          </p>
        </div>
        <Link href="/events" className="btn btn-sm btn-surface shrink-0">
          <FolderOpen size={14} /> 查看全部牌集
        </Link>
      </div>

      {spaces.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-line px-6 py-16 text-center text-[13.5px] text-muted">
          还没有公开空间
        </div>
      ) : (
        <div className="mt-7 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {spaces.map((s) => (
            <SpaceCard key={s.id} space={s} />
          ))}
        </div>
      )}
    </div>
  );
}
