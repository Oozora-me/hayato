import type { Metadata } from 'next';
import Link from 'next/link';
import { getViewer } from '@/lib/server/auth';
import { listSystems } from '@/lib/server/practice/systems';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: '叫牌体系', description: '预置与公开的叫牌体系：2/1 Game Forcing 等。' };

export default async function SystemsPage() {
  const viewer = await getViewer();
  const { items } = listSystems(viewer, 'public');
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className="eyebrow">叫牌体系</div>
      <h1 className="mt-1 text-2xl font-medium">体系库</h1>
      <p className="mt-1 text-sm text-ink-2">预置体系与公开体系；登录后可在练习场选用。</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {items.map((s) => (
          <Link key={s.id} href={`/systems/${s.slug}`} className="rounded-2xl border border-line bg-surface p-4 hover:border-primary/50">
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium">{s.name}</div>
              <span className="rounded border border-line px-1.5 py-0.5 text-xs text-ink-2">{s.isBuiltin ? '预置' : '公开'}</span>
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-ink-2">{s.description || '—'}</p>
            <div className="mt-2 text-xs text-ink-3">版本 v{s.version} · 更新 {s.updatedAt}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
