import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ArrowLeft, FolderOpen, Layers, Sparkles, Trophy, Users } from 'lucide-react';
import { EventsFilter } from '@/components/events-filter';
import { canViewSpace } from '@/lib/server/access';
import { getViewer } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { getSpaceBySlug, listCollections } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

interface SpacePageProps {
  params: Promise<{ slug: string }>;
}

const SPACE_ICON: Record<string, typeof Trophy> = {
  'pro-events': Trophy,
  oozora: Sparkles,
  hegong: Users,
};

export async function generateMetadata({ params }: SpacePageProps): Promise<Metadata> {
  const { slug } = await params;
  ensureSeeded();
  const space = getSpaceBySlug(slug);
  if (!space) return { title: '空间不存在' };
  const viewer = await getViewer();
  if (!canViewSpace(space, viewer)) return { title: '空间不存在' };
  return { title: space.title, description: space.description || space.subtitle };
}

export default async function SpaceDetailPage({ params }: SpacePageProps) {
  const { slug } = await params;
  ensureSeeded();
  const viewer = await getViewer();
  const space = getSpaceBySlug(slug);
  if (!space || !canViewSpace(space, viewer)) notFound();
  const collections = listCollections({ spaceId: space.id, viewer });
  const boardTotal = collections.reduce((sum, c) => sum + c.boardCount, 0);
  const Icon = SPACE_ICON[space.slug] ?? Layers;

  return (
    <div className="container-page py-8 lg:py-10">
      <Link href="/spaces" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted transition-colors hover:text-primary">
        <ArrowLeft size={14} /> 全部空间
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Icon size={22} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[32px] font-bold leading-tight tracking-tight text-ink sm:text-[38px]">{space.title}</h1>
              <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-medium text-primary">
                {space.isPublic ? '公开空间' : '私密空间'}
              </span>
            </div>
            {space.subtitle && <p className="mt-1 text-[14px] text-ink-2">{space.subtitle}</p>}
            {space.description && <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">{space.description}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip">{collections.length} 个牌集</span>
          <span className="chip">{boardTotal.toLocaleString()} 条牌局</span>
        </div>
      </div>

      {collections.length === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
            <FolderOpen size={19} />
          </span>
          <div className="mt-3 text-[15px] font-medium text-ink">这个空间还没有公开牌集</div>
          <p className="mt-1.5 text-[13px] text-muted">
            {viewer.isAdmin ? '管理员可以在后台新建牌集并选择归属空间。' : '这个空间暂时还没有你可见的牌集。'}
          </p>
          {viewer.isAdmin && (
            <Link href="/admin" className="btn btn-sm btn-surface mt-5">
              前往管理后台
            </Link>
          )}
        </div>
      ) : (
        <EventsFilter collections={collections} />
      )}
    </div>
  );
}
