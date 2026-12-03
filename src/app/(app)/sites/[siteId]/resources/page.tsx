import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, Button, Card, EmptyState, Input, PageHeader, Time } from '@/ui';
import { getServices } from '@/app/_data';

export const metadata: Metadata = { title: 'Resources' };

export default async function ResourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { siteId } = await params;
  const q = ((await searchParams).q ?? '').slice(0, 100);
  const { repo } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  let rows;
  try {
    rows = await repo.listResources(siteId, q || undefined);
  } catch {
    rows = null;
  }
  return (
    <>
      <PageHeader title="Resources" description="Product, collection and page URLs we monitor." />
      <form
        method="get"
        role="search"
        aria-label="Search resources"
        style={{ display: 'flex', gap: 12, alignItems: 'end', marginBlockEnd: 16 }}
      >
        <Input label="Path contains" name="q" type="search" defaultValue={q} />
        <Button type="submit" label="Search" variant="primary" />
      </form>
      {rows === null ? (
        <Banner
          status="error"
          title="We couldn't load resources"
          description="Reload the page to try again."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={q ? 'No resources match this search' : 'Resources appear after your first scan'}
        />
      ) : (
        <Card>
          <table aria-label="Resources" style={{ inlineSize: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {['Path', 'Type', 'State', 'Last status', 'Last checked'].map((h) => (
                  <th key={h} scope="col" style={{ textAlign: 'start', paddingBlock: 8 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  style={{ blockSize: 40, borderBlockStart: '1px solid var(--color-border, #ddd)' }}
                >
                  <td>
                    <Link href={`/sites/${siteId}/resources/${r.id}`}>{r.path}</Link>
                    {r.isWatchlisted ? ' (watchlist)' : ''}
                  </td>
                  <td>{r.type}</td>
                  <td>{r.state}</td>
                  <td>{r.lastStatus ?? '-'}</td>
                  <td>
                    <Time iso={r.lastCheckedAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
