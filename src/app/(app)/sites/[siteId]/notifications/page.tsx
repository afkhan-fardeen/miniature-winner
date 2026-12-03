import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, Card, EmptyState, PageHeader } from '@/ui';
import { getServices } from '@/app/_data';
import { PrefsForm } from './PrefsForm';

export const metadata: Metadata = { title: 'Notifications' };

export default async function NotificationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { siteId } = await params;
  const tab = (await searchParams).tab === 'preferences' ? 'preferences' : 'inbox';
  const { repo } = await getServices();
  if (!(await repo.getSite(siteId))) notFound();
  const prefs = tab === 'preferences' ? await repo.getPrefs().catch(() => null) : null;
  const link = (t: string, label: string) => (
    <Link
      href={`/sites/${siteId}/notifications?tab=${t}`}
      aria-current={tab === t ? 'page' : undefined}
      style={{ fontWeight: tab === t ? 700 : 400 }}
    >
      {label}
    </Link>
  );
  return (
    <>
      <PageHeader title="Notifications" description="Alerts we send and how you receive them." />
      <nav
        aria-label="Notification sections"
        style={{ display: 'flex', gap: 16, marginBlockEnd: 16 }}
      >
        {link('inbox', 'Inbox')}
        {link('preferences', 'Preferences')}
      </nav>
      {tab === 'inbox' ? (
        <EmptyState title="You're all caught up">
          New alerts appear here as soon as we confirm an issue.
        </EmptyState>
      ) : prefs ? (
        <Card>
          <PrefsForm initial={prefs} />
        </Card>
      ) : (
        <Banner
          status="error"
          title="We couldn't load your preferences"
          description="Reload the page to try again."
        />
      )}
    </>
  );
}
