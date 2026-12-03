import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, EmptyState, LinkButton, PageHeader } from '@/ui';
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
        <Card>
          <table aria-label="Watchlist" style={{ inlineSize: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th scope="col" style={{ textAlign: 'start' }}>
                  Resource
                </th>
                <th scope="col" style={{ textAlign: 'start' }}>
                  Last status
                </th>
                {can(org.role, 'edit_watchlist') ? (
                  <th scope="col" style={{ textAlign: 'start' }}>
                    Actions
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {resources.map((r) => (
                <tr
                  key={r.id}
                  style={{ blockSize: 44, borderBlockStart: '1px solid var(--color-border, #ddd)' }}
                >
                  <td>
                    <Link href={`/sites/${siteId}/resources/${r.id}`}>{r.path}</Link>
                  </td>
                  <td>{r.lastStatus ?? 'Not checked yet'}</td>
                  {can(org.role, 'edit_watchlist') ? (
                    <td>
                      <UnpinButton siteId={siteId} resourceId={r.id} path={r.path} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
