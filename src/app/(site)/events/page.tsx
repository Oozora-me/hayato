import Link from 'next/link';
import { ArrowRight, Trophy } from 'lucide-react';
import { CollectionCard } from '@/components/collection-card';
import { ensureSeeded } from '@/lib/server/importer';
import { getSiteStats, listCollections } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '赛事存档',
  description: '浏览 BridgeDeck 内置的真实桥牌赛事牌谱：按阶段与轮次查看每一副牌的四手牌、叫牌与打牌记录。',
};

export default function EventsPage() {
  ensureSeeded();
  const collections = listCollections();
  const stats = getSiteStats();

  return (
    <div className="container-page py-10 lg:py-14">
      <div className="max-w-3xl">
        <div className="eyebrow inline-flex items-center gap-2">
          <Trophy size={13} /> 赛事与牌谱存档
        </div>
        <h1 className="mt-3 font-display text-[38px] font-bold leading-tight tracking-tight text-ink sm:text-[46px]">赛事存档</h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
          这里收录了带完整 PBN 记录的真实桥牌赛事。每一条记录都包含四手牌、叫牌与打牌过程，点开任意牌局即可进入工作台查看双明手、PAR 最佳定约，
          并逐张演示打牌过程。
        </p>
        <div className="mt-5 flex flex-wrap gap-2 text-[12.5px] text-muted">
          <span className="chip">{collections.length} 个牌集</span>
          <span className="chip">{stats.rounds} 个轮次</span>
          <span className="chip">{stats.boards.toLocaleString('en-US')} 条牌局记录</span>
          <span className="chip">{stats.players} 位牌手</span>
        </div>
      </div>

      {collections.length === 0 ? (
        <div className="mt-12 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
          <div className="text-[15px] font-medium text-ink">还没有公开的赛事牌集</div>
          <p className="mt-2 text-[13.5px] text-muted">管理员可以在后台创建牌集并导入 PBN 文件，或运行 npm run seed 载入内置赛事。</p>
          <Link href="/admin" className="btn btn-sm btn-primary mt-5">
            前往管理后台 <ArrowRight size={14} />
          </Link>
        </div>
      ) : (
        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {collections.map((c) => (
            <CollectionCard key={c.id} collection={c} />
          ))}
        </div>
      )}
    </div>
  );
}
