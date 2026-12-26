import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/auth-form';
import { getCurrentUser } from '@/lib/server/auth';
import { safeNextPath } from '@/lib/safe-next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '登录',
  description: '登录 Hayato 桥牌牌谱工作台，管理个人牌集与上传牌局。',
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next, '/');
  const user = await getCurrentUser();
  if (user) redirect(next);
  return <AuthForm mode="login" next={sp.next} />;
}
