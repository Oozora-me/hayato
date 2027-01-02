import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getViewer } from '@/lib/server/auth';
import { getSystemDetail } from '@/lib/server/practice/systems';
import SystemExplorer from '@/components/systems/system-explorer';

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
  return (
    <div className="container-page py-8 lg:py-10">
      <SystemExplorer detail={detail} loggedIn={viewer.userId !== null} />
    </div>
  );
}
