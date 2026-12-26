import { AdminConsole } from '@/components/admin/admin-console';
import { AdminLogin } from '@/components/admin/admin-login';
import { getCurrentUser, isAdmin, isDefaultPassword } from '@/lib/server/auth';
import { countPendingUsers } from '@/lib/server/users';
import { getSetting } from '@/lib/server/db';
import { ensureSeeded } from '@/lib/server/importer';
import { getCollectionDetail, listCollections, listSpaces, type CollectionDetail } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '管理后台',
  description: '管理空间、牌集与牌局、导入 PBN、用户与成员权限，查看访问统计、反馈及服务器状态。',
};

export default async function AdminPage() {
  ensureSeeded();
  const user = await getCurrentUser();
  const authed = await isAdmin();
  if (!authed) {
    return (
      <AdminLogin
        defaultPasswordInUse={isDefaultPassword()}
        signedIn={user ? { username: user.username, displayName: user.displayName, role: user.role } : null}
      />
    );
  }

  const collections = listCollections({ includePrivate: true })
    .map((c) => getCollectionDetail(c.id))
    .filter((c): c is CollectionDetail => Boolean(c));
  const spaces = listSpaces({ includePrivate: true });

  return <AdminConsole collections={collections} spaces={spaces} seededAt={getSetting('seeded_at')} pendingUserCount={countPendingUsers()} />;
}
