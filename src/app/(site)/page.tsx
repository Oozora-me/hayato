import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  FileText,
  FolderOpen,
  MonitorUp,
  PencilLine,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { BridgeTable } from '@/components/board/bridge-table';
import { CollectionCard } from '@/components/collection-card';
import { parsePbn } from '@/lib/core/pbn';
import type { Board } from '@/lib/core/types';
import { getDb } from '@/lib/server/db';
import { ensureSeeded } from '@/lib/server/importer';
import { getSiteStats, listCollections } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

interface HeroPick {
  id: number;
  board: Board;
  label: string;
}

function pickHeroBoard(): HeroPick | null {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, pbn FROM boards WHERE has_play = 1 ORDER BY id LIMIT 12')
    .all() as unknown as { id: number; pbn: string }[];
  for (const row of rows) {
    const { boards } = parsePbn(row.pbn);
    const board = boards[0];
    if (!board || !board.hasDeal || board.auction.length === 0) continue;
    const roomRaw = board.tags.Room ?? '';
    const room = /open/i.test(roomRaw) ? '开室' : /closed/i.test(roomRaw) ? '闭室' : roomRaw;
    const parts = [
      board.tags.Event,
      board.tags.Round,
      board.tags.Table ? `${board.tags.Table} 桌` : null,
      room || null,
      board.tags.Board ? `第 ${board.tags.Board} 副` : null,
    ].filter((x): x is string => Boolean(x));
    return { id: row.id, board, label: parts.join(' · ') };
  }
  return null;
}

const FEATURES = [
  {
    icon: FileText,
    title: '自研 PBN 2.1 解析与导出',
    body: '完整处理标签、Auction / Play 段、=n= 注释引用、$n NAG、!? 后缀与 ^I 违规标记。解析诊断逐条定位，编辑后可无损导出标准 PBN。',
  },
  {
    icon: PencilLine,
    title: '可视化牌局编辑',
    body: '牌型可逐张点选、随机发牌或整段粘贴 Deal；叫牌按叫牌卡点选并自动校验是否合法；出牌逐张录入并自动判定每墩赢家。',
  },
  {
    icon: Calculator,
    title: '本机双明手分析',
    body: '基于 Web Worker + WASM（bridge-dds）在浏览器内完成求解：四家五门定约的可得墩数表、当前定约解读与 PAR 最佳定约，结果自动缓存。',
  },
  {
    icon: Trophy,
    title: '专业赛事存档',
    body: '已内置 2026 USBC 公开组 / 混合组全部轮次的真实牌局。按 赛事 → 阶段 → 轮次 浏览，同轮同桌开室 / 闭室并排对照，自动计算 IMP 差。',
  },
  {
    icon: MonitorUp,
    title: '为投屏与教学而生',
    body: '一键进入投屏演示：牌桌随视口等比放大，右侧面板讲解叫牌、打牌与双明手。空格逐张出牌、Shift+空格回退、方向键切换牌局。',
  },
  {
    icon: FolderOpen,
    title: '本地牌库与后台导入',
    body: '无需登录即可把任意 PBN 导入浏览器本地牌库（IndexedDB）随时复盘；管理员可在后台批量导入、编辑并维护属于团队的牌集。',
  },
];

export default function HomePage() {
  ensureSeeded();
  const stats = getSiteStats();
  const collections = listCollections();
  const hero = pickHeroBoard();

  const statItems = [
    { label: '条牌局记录', value: stats.boards },
    { label: '个轮次', value: stats.rounds },
    { label: '个赛事 / 牌集', value: stats.collections },
    { label: '位牌手', value: stats.players },
  ];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div
            className="absolute -left-40 -top-32 h-[480px] w-[480px] rounded-full opacity-70 blur-3xl"
            style={{ background: 'radial-gradient(circle, var(--primary-soft), transparent 65%)' }}
          />
          <div
            className="absolute -right-24 top-10 h-[420px] w-[420px] rounded-full opacity-60 blur-3xl"
            style={{ background: 'radial-gradient(circle, var(--gold-soft), transparent 65%)' }}
          />
        </div>

        <div className="container-page grid items-center gap-10 py-12 lg:grid-cols-[1.02fr_1fr] lg:gap-14 lg:py-16">
          <div className="animate-rise">
            <div className="eyebrow inline-flex items-center gap-2">
              <Sparkles size={13} /> PBN 解析 · 编辑 · 双明手 · 赛事存档
            </div>
            <h1 className="mt-4 font-display text-[40px] font-bold leading-[1.08] tracking-tight text-ink sm:text-[52px] lg:text-[58px]">
              把每一副牌，
              <br />
              <span className="relative inline-block">
                <span className="relative z-10">讲清楚。</span>
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-1.5 z-0 h-3 rounded-full opacity-70 sm:bottom-2 sm:h-4"
                  style={{ background: 'linear-gradient(90deg, var(--gold-soft), transparent)' }}
                />
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-ink-2">
              BridgeDeck 是面向桥牌复盘与教学的牌谱工作台：导入任意 PBN，在浏览器里编辑牌型、叫牌与出牌，即时查看双明手与 PAR 最佳定约，
              再一键投屏逐张讲解——全部都在本机完成，无需安装任何软件。
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/events" className="btn btn-primary px-5 py-2.5 text-[14.5px]">
                <Trophy size={16} /> 浏览赛事存档
              </Link>
              <Link href="/library" className="btn btn-outline px-5 py-2.5 text-[14.5px]">
                <FolderOpen size={16} /> 导入我的 PBN
              </Link>
            </div>

            <dl className="mt-9 grid max-w-xl grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              {statItems.map((item) => (
                <div key={item.label}>
                  <dt className="text-[11.5px] text-muted">{item.label}</dt>
                  <dd className="mt-0.5 font-display text-[26px] font-bold leading-none tracking-tight text-ink tnum">
                    {item.value.toLocaleString('en-US')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {hero && (
            <div className="animate-rise delay-2 relative">
              <div
                aria-hidden
                className="absolute -inset-5 -z-10 rounded-[36px] opacity-80 blur-2xl"
                style={{ background: 'radial-gradient(60% 60% at 55% 35%, var(--gold-soft), transparent 70%)' }}
              />
              <div className="card overflow-hidden p-3">
                <BridgeTable board={hero.board} />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1.5 pb-1">
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-ink-2">{hero.label}</div>
                    <div className="text-[11.5px] text-muted">来自 2026 USBC 真实牌局 · 可进入工作台查看双明手</div>
                  </div>
                  <Link href={`/boards/${hero.id}`} className="btn btn-sm btn-primary shrink-0">
                    查看这副牌 <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 功能特性 */}
      <section className="container-page py-10 lg:py-14">
        <div className="max-w-2xl">
          <div className="eyebrow">核心能力</div>
          <h2 className="mt-2 font-display text-[30px] font-bold leading-tight tracking-tight text-ink sm:text-[36px]">
            从一份 PBN 文件，到一堂讲得透的复盘课
          </h2>
          <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
            解析、编辑、计算与演示被放进同一个工作台，数据模型与领域逻辑分层独立，方便持续加入叫牌体系、统计分析等新功能。
          </p>
        </div>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card group p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[var(--shadow-float)]">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary transition-transform duration-300 group-hover:scale-105">
                <f.icon size={19} />
              </span>
              <h3 className="mt-4 text-[15.5px] font-semibold text-ink">{f.title}</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 赛事存档 */}
      {collections.length > 0 && (
        <section className="container-page py-6 lg:py-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="eyebrow">赛事存档</div>
              <h2 className="mt-2 font-display text-[30px] font-bold leading-tight tracking-tight text-ink sm:text-[34px]">
                真实赛事牌局，已可直接复现
              </h2>
              <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
                每份记录都包含四手牌、开室与闭室的完整叫牌与打牌过程；进入任意牌局即可查看双明手、PAR 与逐张出牌演示。
              </p>
            </div>
            <Link href="/events" className="btn btn-sm btn-outline">
              查看全部 <ArrowRight size={14} />
            </Link>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {collections.slice(0, 6).map((c) => (
              <CollectionCard key={c.id} collection={c} />
            ))}
          </div>
        </section>
      )}

      {/* 使用路径 */}
      <section className="container-page py-10 lg:py-14">
        <div className="card relative overflow-hidden px-6 py-8 sm:px-10 sm:py-10">
          <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 select-none font-display text-[220px] leading-none text-primary-soft/70">
            ♣
          </div>
          <div className="relative">
            <div className="eyebrow">三步开始</div>
            <h2 className="mt-2 font-display text-[28px] font-bold tracking-tight text-ink sm:text-[32px]">
              三种用法，总有一款适合当下
            </h2>
            <div className="mt-7 grid gap-6 md:grid-cols-3">
              {[
                {
                  no: '01',
                  title: '看赛事：直接进存档',
                  body: '在「赛事存档」里按阶段和轮次找到想看的牌局，同轮同桌的开室 / 闭室会并排显示，点开就是带双明手的完整工作台。',
                },
                {
                  no: '02',
                  title: '讲牌：投屏演示',
                  body: '在工作台点「投屏演示」，牌桌铺满大屏。用空格一张一张翻牌，右侧随时切换双明手表、叫牌过程与打牌记录。',
                },
                {
                  no: '03',
                  title: '录牌：本地牌库或后台',
                  body: '自己的 PBN 可直接拖进「牌谱工作台」存入浏览器本地牌库；需要团队共享或发布，就用管理后台批量导入并开放访问。',
                },
              ].map((step) => (
                <div key={step.no}>
                  <div className="font-display text-[34px] font-bold leading-none text-gold/80">{step.no}</div>
                  <h3 className="mt-2.5 text-[15.5px] font-semibold text-ink">{step.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
