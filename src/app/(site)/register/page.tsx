import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { UserPlus } from 'lucide-react';
import { AuthForm } from '@/components/auth/auth-form';
import { getCurrentUser } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { listRegisterableSpaces } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '注册',
  description: '注册 Hayato 账号，加入桥牌空间并创建自己的个人牌集。',
};

interface RegisterPageProps {
  searchParams: Promise<{ next?: string; space?: string }>;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  ensureSeeded();
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (user) redirect('/me');
  const spaces = listRegisterableSpaces();
  if (spaces.length === 0) {
    return (
      <div className="container-page flex min-h-[58vh] items-center justify-center py-12">
        <div className="card w-full max-w-md p-7 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-muted">
            <UserPlus size={20} />
          </span>
          <h1 className="mt-4 font-display text-[24px] font-bold tracking-tight text-ink">暂未开放注册</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            当前没有开放注册的主空间。管理员可以在「管理后台 → 空间管理」中为空间开启「允许注册」。
          </p>
          <Link href="/" className="btn btn-sm btn-surface mt-5">
            返回首页
          </Link>
        </div>
      </div>
    );
  }
  // 若提供了 space 参数且有效，优先预选对应空间
  const ordered = sp.space && spaces.some((s) => String(s.id) === sp.space)
    ? [...spaces.filter((s) => String(s.id) === sp.space), ...spaces.filter((s) => String(s.id) !== sp.space)]
    : spaces;
  return <AuthForm mode="register" next={sp.next} spaces={ordered} />;
}
