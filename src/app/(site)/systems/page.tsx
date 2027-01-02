import type { Metadata } from 'next';
import { getViewer } from '@/lib/server/auth';
import { listSystems } from '@/lib/server/practice/systems';
import SystemsLibrary from '@/components/systems/systems-library';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '叫牌体系',
  description: '预置与公开的叫牌体系：查看规则树、复制与维护自己的体系。',
};

export default async function SystemsPage() {
  const viewer = await getViewer();
  const publicItems = listSystems(viewer, 'public').items;
  const mineItems = viewer.userId !== null ? listSystems(viewer, 'mine').items : [];
  return (
    <div className="container-page py-8 lg:py-10">
      <SystemsLibrary publicSystems={publicItems} mySystems={mineItems} loggedIn={viewer.userId !== null} />
    </div>
  );
}
