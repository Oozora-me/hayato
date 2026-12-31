import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  ChevronRight,
  FolderOpen,
  Heart,
  Import,
  MonitorUp,
  PencilLine,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { BridgeTable } from '@/components/board/bridge-table';
import { CollectionCard } from '@/components/collection-card';
import { SupportCallout } from '@/components/support-callout';
import { TutorialVideo } from '@/components/tutorial-video';
import { parsePbn } from '@/lib/core/pbn';
import type { Board } from '@/lib/core/types';
import { getDb } from '@/lib/server/db';
import { ensureSeeded } from '@/lib/server/importer';
import { getSiteStats, listCollections } from '@/lib/server/queries';
import { listVisibleSupporters } from '@/lib/server/supporters';

// 首页数据变化不频繁：ISR 缓存 5 分钟，避免每次访问都查库渲染
export const revalidate = 300;

interface HeroPick {
  id: number;
  board: Board;
  label: string;
}

function pickHeroBoard(): HeroPick | null {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.id, b.pbn FROM boards b
       JOIN collections c ON c.id = b.collection_id
       LEFT JOIN spaces s ON s.id = c.space_id
       WHERE b.has_play = 1 AND c.is_public = 1 AND (c.space_id IS NULL OR s.is_public = 1)
       ORDER BY b.id LIMIT 12`,
    )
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
    icon: PencilLine,
    title: 'PBN 解析与编辑',
    body: '完整的 PBN 2.1 解析与导出：牌型、叫牌、打牌逐张编辑，自动校验合法性与赢墩，支持粘贴与批量导入。',
  },
  {
    icon: Calculator,
    title: '双明手分析',
    body: '基于开源 DDS 引擎（bridge-dds WASM）在本机浏览器求解：四家五门定约墩数表、PAR 最佳定约，结果自动缓存。',
  },
  {
    icon: Sparkles,
    title: '实战 / 分析双模式',
    body: '实战模式按牌局记录逐张出牌；分析模式在每张牌后给出双明手结果（=/+n/−n），可点选任意候选牌继续推演。',
  },
  {
    icon: MonitorUp,
    title: '投屏与教学',
    body: '一键进入投屏演示：牌桌随大屏缩放，空格逐张翻牌，右侧讲解叫牌、打牌与双明手，同轮开室 / 闭室可并排对照。',
  },
  {
    icon: FolderOpen,
    title: '本地牌库与云端牌集',
    body: '无需登录即可把任意 PBN 存入浏览器本地牌库随时复盘；也可以截图识别牌局，或上传发布为云端可分享的牌集。',
  },
  {
    icon: Trophy,
    title: '赛事存档',
    body: '内置真实赛事牌谱（USBC 公开组 / 混合组，以及百慕大杯、威尼斯杯、Vanderbilt、Spingold 等经典决赛），按分类浏览。',
  },
];

export default function HomePage() {
  ensureSeeded();
  const stats = getSiteStats();
  const collections = listCollections();
  const hero = pickHeroBoard();
  const supporters = listVisibleSupporters();

  const statItems = [
    { label: '牌局记录', value: stats.boards },
    { label: '轮次', value: stats.rounds },
    { label: '赛事 / 牌集', value: stats.collections },
    { label: '牌手', value: stats.players },
  ];

  return (
    <>
      {/* Hero */}
      <section className="container-page pb-8 pt-10 lg:pb-10 lg:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-[1.02fr_1fr] lg:gap-12">
          <div className="animate-rise">
            <div className="eyebrow">Hayato · 桥牌牌谱工作台</div>
            <h1 className="mt-3 font-display text-[38px] font-bold leading-[1.12] tracking-tight text-ink sm:text-[46px]">
              把每一副牌，
              <br />
              讲清楚。
            </h1>
            <p className="mt-4 max-w-lg text-[14.5px] leading-relaxed text-ink-2">
              给桥牌复盘与教学用的牌谱工作台：导入 PBN，编辑牌型、叫牌与打牌，查看双明手与 PAR，
              再一键投屏逐张讲解。所有计算都在本机浏览器完成，不需要安装任何软件。
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link href="/events" className="btn btn-primary px-4.5 py-2.5 text-[14px]">
                <Trophy size={15} /> 浏览赛事存档
              </Link>
              <Link href="/library" className="btn btn-outline px-4.5 py-2.5 text-[14px]">
                <Import size={15} /> 导入我的 PBN
              </Link>
              <TutorialVideo />
            </div>

            <dl className="mt-8 grid max-w-lg grid-cols-4 gap-x-4 gap-y-2 border-t border-line/80 pt-4">
              {statItems.map((item) => (
                <div key={item.label}>
                  <dt className="text-[11px] text-muted">{item.label}</dt>
                  <dd className="mt-0.5 font-display text-[22px] font-bold leading-none tracking-tight text-ink tnum">
                    {item.value.toLocaleString('en-US')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {hero && (
            <div className="animate-rise delay-2">
              <div className="card overflow-hidden p-3">
                <BridgeTable board={hero.board} />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1.5 pb-1">
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-ink-2">{hero.label}</div>
                    <div className="text-[11.5px] text-muted">真实赛事牌局 · 可进入工作台查看双明手与逐张推演</div>
                  </div>
                  <Link href={`/boards/${hero.id}`} className="btn btn-sm btn-surface shrink-0">
                    查看这副牌 <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 能力 */}
      <section className="container-page py-8 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="eyebrow">主要能力</div>
            <h2 className="mt-1.5 font-display text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-[30px]">
              从一份 PBN 文件，到一堂讲得透的复盘课
            </h2>
          </div>
          <p className="max-w-md text-[12.5px] leading-relaxed text-muted">
            解析、编辑、计算与演示放在同一个工作台里。双明手引擎采用开源 DDS（bridge-dds WASM 移植），向原作者与维护者致谢。
          </p>
        </div>

        <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-4.5">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <f.icon size={16} />
                </span>
                <h3 className="text-[14.5px] font-semibold text-ink">{f.title}</h3>
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed text-ink-2">{f.body}</p>
            </div>
          ))}
        </div>

        {/* AI 说明条 */}
        <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-2xl border border-line bg-surface/70 px-4 py-3 text-[12.5px] text-ink-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Sparkles size={14} className="text-gold" />
            AI 牌局点评（可选）
          </span>
          <span className="text-muted">
            工作台内置「AI 点评」页，已接入智谱 GLM-4-Flash 与 DeepSeek（deepseek-flash），会结合当前牌局 PBN 和双明手结果回答；模型生成内容仅供参考。
          </span>
        </div>
      </section>

      {/* 赛事存档 */}
      {collections.length > 0 && (
        <section className="container-page py-8 lg:py-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="eyebrow">赛事存档</div>
              <h2 className="mt-1.5 font-display text-[26px] font-bold leading-tight tracking-tight text-ink sm:text-[30px]">
                真实赛事与牌局，按分类浏览
              </h2>
            </div>
            <Link href="/events" className="btn btn-sm btn-outline">
              查看全部 <ArrowRight size={13} />
            </Link>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {collections.slice(0, 6).map((c) => (
              <CollectionCard key={c.id} collection={c} />
            ))}
          </div>
        </section>
      )}

      {/* 快速入口 */}
      <section className="container-page py-6 lg:py-8">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            {
              href: '/events',
              title: '看赛事',
              body: '按分类、阶段和轮次找到牌局，同轮同桌的开室 / 闭室并排对照。',
            },
            {
              href: '/library',
              title: '导入或截图识别',
              body: '自己的 PBN 拖进本地牌库；没有文件也可以上传牌桌截图识别成 PBN。',
            },
            {
              href: hero ? `/boards/${hero.id}` : '/events',
              title: '进工作台',
              body: '看双明手、切换实战/分析模式、点候选牌推演，或一键投屏演示。',
            },
          ].map((item) => (
            <Link key={item.title} href={item.href} className="card group flex items-center justify-between gap-3 p-4 transition-colors hover:border-gold/50">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-ink">{item.title}</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{item.body}</p>
              </div>
              <ChevronRight size={16} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
            </Link>
          ))}
        </div>

        <div className="mt-8 border-t border-line/70 pt-8">
          <div className="mx-auto flex max-w-4xl flex-col items-center gap-7 text-center lg:flex-row lg:items-center lg:justify-between lg:gap-12 lg:text-left">
            <SupportCallout className="max-w-md" />

            {supporters.length > 0 && (
              <div
                className="flex w-full flex-col items-center gap-2.5 border-t border-line/60 pt-6 lg:w-auto lg:max-w-sm lg:shrink-0 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0"
                data-support-wall
              >
                <div className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.2em] text-muted">
                  <Heart size={11} className="text-gold" /> 打赏墙
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 lg:justify-end">
                  {supporters.map((s) => {
                    const initial = (s.displayName || '?').slice(0, 1).toUpperCase();
                    return (
                      <div key={s.id} className="flex items-center gap-2.5 text-left">
                        {s.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={s.avatarUrl}
                            alt={s.displayName}
                            className="h-9 w-9 shrink-0 rounded-full border border-gold/35 bg-surface-2 object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold/35 bg-gold-soft text-[12px] font-bold text-gold">
                            {initial}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                            <span>{s.displayName}</span>
                            {s.badge && <span className="rounded-full bg-gold-soft/70 px-1.5 py-0.5 text-[10px] font-medium text-gold">{s.badge}</span>}
                          </div>
                          {s.message && <div className="mt-0.5 max-w-40 truncate text-[11px] text-muted">{s.message}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11.5px] text-muted/85">谢谢这些朋友的支持，让 Hayato 得以持续在线。</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
