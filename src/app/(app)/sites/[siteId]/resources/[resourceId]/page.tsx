import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Card, PageHeader, Stack, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { can } from '@/lib/auth';
import { ResourceActions } from './ResourceActions';

export const metadata: Metadata = { title: 'Resource' };

export default async function ResourcePage({
  params,
}: {
  params: Promise<{ siteId: string; resourceId: string }>;
}) {
  const { siteId, resourceId } = await params;
  const { repo } = await getServices();
  const [r, org] = await Promise.all([
    repo.getResource(siteId, resourceId).catch(() => null),
    repo.getOrg(),
  ]);
  if (!r) notFound();
  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Resources', href: `/sites/${siteId}/resources` },
          { label: r.path },
        ]}
        title={r.path}
        description={`${r.type}, ${r.state}`}
        actions={
          <ResourceActions
            siteId={siteId}
            resourceId={r.id}
            isWatchlisted={r.isWatchlisted}
            canWatch={can(org.role, 'edit_watchlist')}
          />
        }
      />
      <Stack>
        <Card title="Status over time">
          <ol
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
              listStyle: 'none',
              padding: 0,
              margin: 0,
            }}
          >
            {r.statusHistory.map((s) => (
              <li
                key={s.at}
                style={{
                  border: '1px solid var(--color-border-emphasized, #888)',
                  borderRadius: 0,
                  padding: '2px 8px',
                }}
              >
                {s.status} <span style={{ fontSize: 12 }}>({s.ms} ms)</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="SEO snapshots">
          <table
            aria-label="SEO snapshots"
            style={{ inlineSize: '100%', borderCollapse: 'collapse' }}
          >
            <thead>
              <tr>
                {['Captured', 'Title', 'Description', 'Change'].map((h) => (
                  <th key={h} scope="col" style={{ textAlign: 'start' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.snapshots.map((s) => (
                <tr key={s.at}>
                  <td>
                    <Time iso={s.at} />
                  </td>
                  <td>{s.title}</td>
                  <td>{s.description}</td>
                  <td>{s.changed ? 'Changed' : 'No change'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </Stack>
    </>
  );
}
