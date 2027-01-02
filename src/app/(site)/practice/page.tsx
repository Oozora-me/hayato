import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GraduationCap } from 'lucide-react';
import { requirePracticePage } from '@/lib/server/practice/access';
import { listSystems } from '@/lib/server/practice/systems';
import PracticeWorkbench, { type SystemSummary } from '@/components/practice/practice-workbench';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '练习场',
  description: '按约束发牌、无对手或有敌手叫牌练习、Alert 与推断面板、双明手复盘。',
};

export default async function PracticePage() {
  const gate = await requirePracticePage();
  if (gate.denied === 'login') redirect('/login?next=/practice');
  if (gate.denied === 'forbidden') {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <div className="eyebrow">练习场</div>
        <h1 className="mt-3 text-2xl font-medium">练习场暂未开放</h1>
        <p className="mt-2 text-sm text-ink-2">当前账号暂未获得访问权限，开放后会在导航中显示入口。</p>
        <Link href="/" className="btn btn-surface btn-sm mt-5">返回首页</Link>
      </div>
    );
  }
  const publicItems = listSystems(gate.viewer, 'public').items;
  const mineItems = gate.user ? listSystems(gate.viewer, 'mine').items : [];
  const merged = new Map<number, (typeof publicItems)[number]>();
  for (const s of [...publicItems, ...mineItems]) merged.set(s.id, s);
  const systems: SystemSummary[] = [...merged.values()].map((s) => ({
    id: s.id, slug: s.slug, name: s.name, description: s.description,
    isBuiltin: s.isBuiltin, isPublic: s.isPublic, version: s.version,
  }));
  return (
    <div className="container-page py-8 lg:py-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="eyebrow flex items-center gap-1.5"><GraduationCap size={14} /> 练习场</div>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight sm:text-3xl">叫牌练习</h1>
          <p className="mt-2 max-w-2xl text-sm text-ink-2">先按条件发牌，再和体系叫完这一副。叫完可以看双明手，也可以撤回重叫。点叫品能看到公开含义。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link href="/practice/records" className="btn btn-surface btn-sm min-h-10">我的练习记录</Link>
          <Link href="/systems" className="btn btn-ghost btn-sm min-h-10">叫牌体系</Link>
        </div>
      </div>
      <div className="mt-4">
        <PracticeWorkbench systems={systems} loggedIn={Boolean(gate.user)} />
      </div>
    </div>
  );
}
