import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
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
  const systems: SystemSummary[] = listSystems(gate.viewer, 'public').items.map((s) => ({
    id: s.id, slug: s.slug, name: s.name, description: s.description,
    isBuiltin: s.isBuiltin, isPublic: s.isPublic, version: s.version,
  }));
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">练习场</div>
          <h1 className="mt-1 text-2xl font-medium">叫牌练习</h1>
          <p className="mt-1 text-sm text-ink-2">发牌 → 叫牌 → 叫牌结束选择是否查看双明手；支持撤回重叫与推理说明。</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Link href="/practice/records" className="btn btn-surface btn-sm">我的练习记录</Link>
          <Link href="/systems" className="btn btn-ghost btn-sm">叫牌体系</Link>
        </div>
      </div>
      <div className="mt-5">
        <PracticeWorkbench systems={systems} loggedIn={Boolean(gate.user)} />
      </div>
    </div>
  );
}
