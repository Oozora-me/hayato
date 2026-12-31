import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requirePracticePage } from '@/lib/server/practice/access';
import { listSessionSummaries } from '@/lib/server/practice/sessions';
import { nextSeat, type Seat } from '@hayato/bridge-core';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: '练习记录' };

interface RecordItem {
  id: number;
  createdAt: string;
  mode: string;
  userSeat: Seat;
  contractLabel: string | null;
  status: string;
  hasDd: boolean;
  savedBoardId: number | null;
  dealPreview: string;
}

const STATUS_LABEL: Record<string, string> = { auction_ended: '叫牌结束', reviewed: '已看双明手', played: '已打牌' };

export default async function PracticeRecordsPage() {
  const gate = await requirePracticePage();
  if (gate.denied === 'login') redirect('/login?next=/practice/records');
  if (gate.denied === 'forbidden') {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <div className="eyebrow">练习场</div>
        <h1 className="mt-3 text-2xl font-medium">练习场暂未开放</h1>
        <Link href="/" className="btn btn-surface btn-sm mt-5">返回首页</Link>
      </div>
    );
  }
  if (!gate.user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10">
        <div className="eyebrow">练习记录</div>
        <h1 className="mt-1 text-2xl font-medium">我的练习记录</h1>
        <p className="mt-3 text-sm text-ink-2">未登录时不保存记录到服务器；登录后完成的练习会自动出现在这里。</p>
        <Link href="/practice" className="btn btn-primary btn-sm mt-4">去练习</Link>
      </div>
    );
  }
  const { items } = listSessionSummaries(gate.user.id, { limit: 50 }) as { items: RecordItem[] };
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">练习记录</div>
          <h1 className="mt-1 text-2xl font-medium">我的练习记录</h1>
        </div>
        <Link href="/practice" className="btn btn-primary btn-sm">继续练习</Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-ink-2">还没有练习记录。</p>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-2">
                <th className="py-2 pr-3">时间</th>
                <th className="py-2 pr-3">模式</th>
                <th className="py-2 pr-3">座位</th>
                <th className="py-2 pr-3">定约</th>
                <th className="py-2 pr-3">状态</th>
                <th className="py-2 pr-3">牌局</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-b border-line/60">
                  <td className="py-2 pr-3 whitespace-nowrap">{r.createdAt}</td>
                  <td className="py-2 pr-3">{r.mode === 'no-opponent' ? '无对手' : '有敌手'}</td>
                  <td className="py-2 pr-3">{r.userSeat}</td>
                  <td className="py-2 pr-3">{r.contractLabel ?? '—'}</td>
                  <td className="py-2 pr-3">{STATUS_LABEL[r.status] ?? r.status}{r.hasDd ? ' · 含双明手' : ''}</td>
                  <td className="py-2 pr-3">{r.savedBoardId ? <Link className="text-primary underline" href={`/boards/${r.savedBoardId}`}>#{r.savedBoardId}</Link> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

void nextSeat;
