import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getViewer } from '@/lib/server/auth';
import { getSystemDetail } from '@/lib/server/practice/systems';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const viewer = await getViewer();
  const detail = getSystemDetail(slug, viewer);
  return { title: detail ? `${detail.name} · 叫牌体系` : '叫牌体系' };
}

export default async function SystemDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const viewer = await getViewer();
  const detail = getSystemDetail(slug, viewer);
  if (!detail) notFound();
  const { definition } = detail;
  const conventions = Object.values(definition.conventions ?? {});
  const states = definition.trees.flatMap((t) => t.states);
  const ruleCount = states.reduce((n, s) => n + s.rules.length, 0) + Object.values(definition.sharedTrees ?? {}).reduce((n, t) => n + t.states.reduce((m, s) => m + s.rules.length, 0), 0);
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="eyebrow">叫牌体系</div>
          <h1 className="mt-1 text-2xl font-medium">{detail.name}</h1>
          <p className="mt-1 text-sm text-ink-2">{detail.description || '—'}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/systems" className="btn btn-surface btn-sm">返回体系库</Link>
          <Link href="/practice" className="btn btn-primary btn-sm">去练习场使用</Link>
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
          <div className="text-xs text-ink-2">版本</div>
          <div className="mt-1 font-medium">v{detail.version} · {detail.isBuiltin ? '预置' : detail.isPublic ? '公开' : '私有'}</div>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
          <div className="text-xs text-ink-2">规模</div>
          <div className="mt-1 font-medium">{states.length} 个状态 · {ruleCount} 条规则</div>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
          <div className="text-xs text-ink-2">约定叫</div>
          <div className="mt-1 font-medium">{conventions.filter((c) => c.enabled).length} 项启用</div>
        </div>
      </div>
      {conventions.length > 0 && (
        <section className="mt-6">
          <div className="eyebrow">约定叫清单</div>
          <ul className="mt-2 grid gap-1.5 text-sm sm:grid-cols-2">
            {Object.entries(definition.conventions ?? {}).map(([id, c]) => (
              <li key={id} className="rounded-lg border border-line bg-surface p-2">
                <span className="font-medium">{c.name}</span>
                <span className="ml-2 text-xs text-ink-2">{c.enabled ? '启用' : '关闭'} · {id}</span>
                {c.description && <div className="mt-0.5 text-xs text-ink-2">{c.description}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-6">
        <div className="eyebrow">规则大纲（只读）</div>
        <div className="mt-2 space-y-2">
          {states.map((s) => (
            <details key={s.id} className="rounded-xl border border-line bg-surface p-3">
              <summary className="cursor-pointer text-sm font-medium">{s.id} <span className="ml-2 font-mono text-xs text-ink-2">{s.pattern}</span> <span className="ml-1 text-xs text-ink-3">{s.rules.length} 条规则</span></summary>
              <ul className="mt-2 space-y-1 text-sm">
                {s.rules.map((r) => (
                  <li key={r.id} className="flex flex-wrap gap-2">
                    <span className="rounded border border-line px-1.5 py-0.5 font-mono text-xs">{r.call}</span>
                    <span className="text-ink-2">{r.explain ?? r.id}</span>
                    {r.alert?.required && <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs text-red-600">Alert</span>}
                    <span className="text-xs text-ink-3">{r.id} · p{r.priority ?? 0}</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
