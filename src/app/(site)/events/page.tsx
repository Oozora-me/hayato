import Link from 'next/link';
import { ArrowRight, Tag } from 'lucide-react';
import { EventsFilter } from '@/components/events-filter';
import { getViewer } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { getSiteStats, listCollections } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '赛事存档',
  description: '浏览 Hayato 内置的真实桥牌赛事牌谱：按阶段与轮次查看每一副牌的四手牌、叫牌与打牌记录。',
};

export default async function EventsPage() {
  ensureSeeded();
  const viewer = await getViewer();
  const collections = listCollections({ viewer });
  const stats = getSiteStats();

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <span className="chip">{collections.length} 个牌集</span>
          <span className="chip">{stats.rounds} 个轮次</span>
          <span className="chip">{stats.boards.toLocaleString('en-US')} 条牌局记录</span>
          <span className="chip">{stats.players} 位牌手</span>
        </div>
        <Link href="/tags" className="btn btn-sm btn-surface">
          <Tag size={14} /> 按标签找牌例
        </Link>
      </div>

      {collections.length === 0 ? (
        <div className="mt-12 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <div className="text-[15px] font-medium text-ink">还没有公开的赛事牌集</div>
          <p className="mt-2 text-[13.5px] text-muted">管理员可以在后台创建牌集并导入 PBN 文件，或运行 npm run seed 载入内置赛事。</p>
          {viewer.isAdmin && (
            <Link href="/admin" className="btn btn-sm btn-primary mt-5">
              前往管理后台 <ArrowRight size={14} />
            </Link>
          )}
        </div>
      ) : (
        <EventsFilter collections={collections} />
      )}
    </div>
  );
}
