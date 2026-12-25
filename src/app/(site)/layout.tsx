import { AnalyticsTracker } from '@/components/analytics-tracker';
import { ChangelogDialog } from '@/components/changelog';
import { FeedbackWidget } from '@/components/feedback-widget';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative z-[1] flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
      <FeedbackWidget />
      <ChangelogDialog />
      <AnalyticsTracker />
    </div>
  );
}
