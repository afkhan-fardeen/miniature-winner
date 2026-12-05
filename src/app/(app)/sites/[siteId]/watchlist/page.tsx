import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DataTable, EmptyState, LinkButton, PageHeader, Pill } from '@/ui';
import { getServices } from '@/app/_data';
import { can } from '@/lib/auth';
import { UnpinButton } from './UnpinButton';

export const metadata: Metadata = { title: 'Watchlist' };

export default async function WatchlistPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { repo } = await getServices();
  const [site, org] = await Promise.all([repo.getSite(siteId), repo.getOrg()]);
  if (!site) notFound();
  const resources = (await repo.listResources(siteId).catch(() => [])).filter(
    (r) => r.isWatchlisted,
  );
  return (
    <>
      <PageHeader
        title="Watchlist"
        description="Products and pages that must stay live. Failures here are Critical and checked every 15 minutes."
        actions={<LinkButton href={`/sites/${siteId}/resources`}>Browse resources</LinkButton>}
      />
      {resources.length === 0 ? (
        <EmptyState
          title="Nothing on the watchlist yet"
          action={
            <LinkButton href={`/sites/${siteId}/resources`} primary>
              Pin a resource
            </LinkButton>
          }
        >
          Pin the products you cannot afford to lose and we alert you the moment one breaks.
        </EmptyState>
      ) : (
        <DataTable
          label="Watchlist"
          rows={resources}
          idKey="id"
          columns={[
            {
              key: 'path',
              header: 'Resource',
              render: (r) => (
                <Link href={`/sites/${siteId}/resources/${r.id}`}>
                  <code>{r.path}</code>
                </Link>
              ),
            },
            {
              key: 'lastStatus',
              header: 'Last status',
              render: (r) => (
                <Pill
                  tone={
                    r.lastStatus && r.lastStatus < 400 ? 'ok' : r.lastStatus ? 'crit' : 'neutral'
                  }
                >
                  {r.lastStatus ?? 'Not checked yet'}
                </Pill>
              ),
            },
            ...(can(org.role, 'edit_watchlist')
              ? [
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (r: (typeof resources)[number]) => (
                      <UnpinButton siteId={siteId} resourceId={r.id} path={r.path} />
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
    </>
  );
}
