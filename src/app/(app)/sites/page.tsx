import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, EmptyState, LinkButton, PageHeader, Time } from '@/ui';
import { getServices } from '@/app/_data';

export const metadata: Metadata = { title: 'Sites' };

export default async function SitesPage() {
  const { repo } = await getServices('/sites');
  const [sites, billing] = await Promise.all([
    repo.listSites(),
    repo.getBilling().catch(() => null),
  ]);
  const atLimit = billing ? sites.length >= billing.plan.maxSites : false;
  return (
    <>
      <PageHeader
        title="Sites"
        description={
          billing
            ? `${sites.length} of ${billing.plan.maxSites} sites on the ${billing.plan.name} plan.`
            : undefined
        }
        actions={
          atLimit ? (
            <LinkButton href="/settings/billing">Upgrade for more sites</LinkButton>
          ) : (
            <LinkButton href="/sites/new" primary>
              Add site
            </LinkButton>
          )
        }
      />
      {sites.length === 0 ? (
        <EmptyState
          title="No sites yet"
          action={
            <LinkButton href="/sites/new" primary>
              Add your first site
            </LinkButton>
          }
        >
          Add your store domain, prove it is yours, and we start monitoring.
        </EmptyState>
      ) : (
        <Card>
          <table
            aria-label="Monitored sites"
            style={{ inlineSize: '100%', borderCollapse: 'collapse' }}
          >
            <thead>
              <tr>
                {['Domain', 'Status', 'Open issues', 'Last scan'].map((h) => (
                  <th key={h} scope="col" style={{ textAlign: 'start', paddingBlock: 8 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr
                  key={s.id}
                  style={{ borderBlockStart: '1px solid var(--color-border, #ddd)', blockSize: 40 }}
                >
                  <td>
                    <Link
                      href={
                        s.status === 'pending_verification'
                          ? `/sites/${s.id}/verify`
                          : `/sites/${s.id}/overview`
                      }
                    >
                      {s.domain}
                    </Link>
                  </td>
                  <td>{s.status === 'verified' ? 'Monitoring' : 'Waiting for verification'}</td>
                  <td>{s.openIssues}</td>
                  <td>
                    <Time iso={s.lastScanAt} />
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
