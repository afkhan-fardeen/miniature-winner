import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Banner,
  Button,
  DataTable,
  EmptyState,
  Input,
  PageHeader,
  Pill,
  Select,
  Time,
  Toolbar,
} from '@/ui';
import { getServices } from '@/app/_data';

export const metadata: Metadata = { title: 'Resources' };

const PAGE = 50;

export default async function ResourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ q?: string; page?: string; type?: string; state?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const q = (sp.q ?? '').slice(0, 100);
  const type = ['product', 'collection', 'page'].includes(sp.type ?? '') ? sp.type! : '';
  const state = ['active', 'missing', 'excluded'].includes(sp.state ?? '') ? sp.state! : '';
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1);
  const { repo } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  let rows;
  try {
    rows = (await repo.listResources(siteId, q || undefined)).filter(
      (r) => (!type || r.type === type) && (!state || r.state === state),
    );
  } catch {
    rows = null;
  }
  return (
    <>
      <PageHeader title="Resources" description="Product, collection and page URLs we monitor." />
      <Toolbar>
        <form
          method="get"
          role="search"
          aria-label="Search resources"
          style={{ display: 'flex', gap: 12, alignItems: 'end', flex: 1, flexWrap: 'wrap' }}
        >
          <div style={{ flex: '1 1 240px' }}>
            <Input label="Path contains" name="q" type="search" defaultValue={q} />
          </div>
          <div style={{ flex: '0 1 160px' }}>
            <Select
              label="Type"
              name="type"
              defaultValue={type}
              options={[
                { value: '', label: 'All types' },
                { value: 'product', label: 'Products' },
                { value: 'collection', label: 'Collections' },
                { value: 'page', label: 'Pages' },
              ]}
            />
          </div>
          <div style={{ flex: '0 1 160px' }}>
            <Select
              label="State"
              name="state"
              defaultValue={state}
              options={[
                { value: '', label: 'Any state' },
                { value: 'active', label: 'Active' },
                { value: 'missing', label: 'Missing' },
                { value: 'excluded', label: 'Excluded' },
              ]}
            />
          </div>
          <Button type="submit" label="Apply" variant="primary" />
        </form>
      </Toolbar>
      {rows === null ? (
        <Banner
          status="error"
          title="We couldn't load resources"
          description="Reload the page to try again."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          illustration={q || type || state ? 'nomatch' : 'scanning'}
          title={
            q || type || state
              ? 'No resources match these filters'
              : 'Resources appear after your first scan'
          }
        />
      ) : (
        <>
          <DataTable
            label="Resources"
            rows={rows.slice((page - 1) * PAGE, page * PAGE)}
            idKey="id"
            columns={[
              {
                key: 'path',
                header: 'Path',
                render: (r) => (
                  <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                    <Link href={`/sites/${siteId}/resources/${r.id}`}>
                      <code>{r.path}</code>
                    </Link>
                    {r.isWatchlisted ? <Pill tone="info">Watchlist</Pill> : null}
                  </span>
                ),
              },
              { key: 'type', header: 'Type' },
              {
                key: 'state',
                header: 'State',
                render: (r) => (
                  <Pill
                    tone={r.state === 'active' ? 'ok' : r.state === 'missing' ? 'crit' : 'warn'}
                  >
                    {r.state}
                  </Pill>
                ),
              },
              { key: 'lastStatus', header: 'Last status', render: (r) => r.lastStatus ?? '-' },
              {
                key: 'lastCheckedAt',
                header: 'Last checked',
                render: (r) => <Time iso={r.lastCheckedAt} />,
              },
            ]}
          />
          <nav aria-label="Pagination" style={{ display: 'flex', gap: 12, marginBlockStart: 16 }}>
            {page > 1 ? (
              <Link
                href={`?${new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { type } : {}), ...(state ? { state } : {}), page: String(page - 1) })}`}
              >
                Previous page
              </Link>
            ) : null}
            <span>
              Page {page} of {Math.max(1, Math.ceil(rows.length / PAGE))}
            </span>
            {page * PAGE < rows.length ? (
              <Link
                href={`?${new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { type } : {}), ...(state ? { state } : {}), page: String(page + 1) })}`}
              >
                Next page
              </Link>
            ) : null}
          </nav>
        </>
      )}
    </>
  );
}
