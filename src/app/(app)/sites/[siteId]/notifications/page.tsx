import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Banner, Card, EmptyState, NavTabs, PageHeader, Stack } from '@/ui';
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
  return (
    <>
      <PageHeader title="Notifications" description="Alerts we send and how you receive them." />
      <Stack>
        <NavTabs
          label="Notification sections"
          items={[
            {
              href: `/sites/${siteId}/notifications?tab=inbox`,
              label: 'Inbox',
              current: tab === 'inbox',
            },
            {
              href: `/sites/${siteId}/notifications?tab=preferences`,
              label: 'Preferences',
              current: tab === 'preferences',
            },
          ]}
        />
        {tab === 'inbox' ? (
          <Card>
            <EmptyState title="You're all caught up">
              New alerts appear here as soon as we confirm an issue.
            </EmptyState>
          </Card>
        ) : prefs ? (
          <PrefsForm initial={prefs} />
        ) : (
          <Banner
            status="error"
            title="We couldn't load your preferences"
            description="Reload the page to try again."
          />
        )}
      </Stack>
    </>
  );
}
