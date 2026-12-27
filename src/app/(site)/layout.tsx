import { AnalyticsTracker } from '@/components/analytics-tracker';
import { ChangelogDialog } from '@/components/changelog';
import { FeedbackWidget } from '@/components/feedback-widget';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { getCurrentUser, getViewer } from '@/lib/server/auth';
import { countPendingUsers } from '@/lib/server/users';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const viewer = await getViewer();
  const headerUser = user
    ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role, status: user.status, tier: user.tier, isFounder: user.isFounder }
    : null;
  const pendingUserCount = viewer.isAdmin ? countPendingUsers() : 0;
  return (
    <div className="relative z-[1] flex min-h-screen flex-col">
      <SiteHeader user={headerUser} isAdmin={viewer.isAdmin} pendingUserCount={pendingUserCount} />
      <main className="flex-1">{children}</main>
      <SiteFooter isAdmin={viewer.isAdmin} />
      <FeedbackWidget />
      <ChangelogDialog />
      <AnalyticsTracker />
    </div>
  );
}
