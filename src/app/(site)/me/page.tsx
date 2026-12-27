import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { MePanel, type MeMembership, type MePersonalCollection } from '@/components/auth/me-panel';
import { getCurrentUser } from '@/lib/server/auth';
import { ensureSeeded } from '@/lib/server/importer';
import { listPersonalCollectionsForUser } from '@/lib/server/queries';
import { listUserMemberships, maskPhone } from '@/lib/server/users';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '个人中心',
  description: '管理账号资料、个人牌集、所属空间与密码。',
};

export default async function MePage() {
  ensureSeeded();
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/me');
  const memberships: MeMembership[] = listUserMemberships(user.id).map((m) => ({
    spaceId: m.spaceId,
    spaceSlug: m.spaceSlug,
    spaceTitle: m.spaceTitle,
    role: m.role,
    isPrimary: m.isPrimary,
    personalCollectionId: m.personalCollectionId,
    personalCollectionSlug: m.personalCollectionSlug,
  }));
  const personalCollections: MePersonalCollection[] = listPersonalCollectionsForUser(user.id).map((c) => ({
    id: c.id,
    slug: c.slug,
    title: c.title,
    isPublic: c.isPublic,
    spaceTitle: c.spaceTitle,
    boardCount: c.boardCount,
  }));
  return (
    <MePanel
      user={{
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        status: user.status,
        tier: user.tier,
        isFounder: user.isFounder,
        phoneMasked: maskPhone(user.phone),
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
      }}
      memberships={memberships}
      personalCollections={personalCollections}
    />
  );
}
