import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Banner,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  StatCard,
  StatGrid,
  Stack,
  Time,
} from '@/ui';
import { getServices } from '@/app/_data';
import { ActivityChart } from './ActivityChart';
import { RunScanButton } from './RunScanButton';

export const metadata: Metadata = { title: 'Overview' };

const MONITOR_LABEL = {
  active: 'Active',
  scanning: 'Scanning',
  paused: 'Paused',
  attention: 'Needs attention',
} as const;

export default async function OverviewPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { repo } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  const o = await repo.getOverview(siteId);
  if (!o) notFound();
  const { health, counts } = o;
  const needsAttention = o.monitors.filter((m) => m.status === 'attention');
  const delta =
    health.delta === 0
      ? 'unchanged since yesterday'
      : `${health.delta < 0 ? 'down' : 'up'} ${Math.abs(health.delta)} since yesterday`;

  if (site.status === 'pending_verification') {
    return (
      <>
        <PageHeader title="Overview" description={site.domain} />
        <EmptyState
          title="Verify your domain to start monitoring"
          action={
            <LinkButton href={`/sites/${siteId}/verify`} primary>
              Verify ownership
            </LinkButton>
          }
        >
          Monitoring starts after we confirm you own this store.
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Overview"
        description={site.domain}
        actions={<RunScanButton siteId={siteId} />}
      />
      <Stack>
        {needsAttention.length > 0 ? (
          <Banner
            status="warning"
            title={`${needsAttention.map((m) => m.code).join(', ')} monitor needs attention`}
            description={needsAttention[0]?.note ?? 'Check the monitoring status.'}
          />
        ) : null}
        <StatGrid>
          <div>
            <Card title="Health score">
              <p style={{ fontSize: 40, fontWeight: 700, margin: 0 }} aria-hidden>
                {health.score}
                <span style={{ fontSize: 16, fontWeight: 400 }}> / 100</span>
              </p>
              <p
                style={{ margin: '4px 0' }}
              >{`Health score ${health.score} out of 100, ${delta}`}</p>
              <details>
                <summary style={{ cursor: 'pointer', minBlockSize: 32 }}>Why this score</summary>
                {health.deductions.length === 0 ? (
                  <p>No deductions. Everything we check looks healthy.</p>
                ) : (
                  <ul>
                    {health.deductions.map((d) => (
                      <li key={d.label}>
                        {d.label}: minus {d.points}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </Card>
          </div>
          <StatCard label="Active issues" value={counts.active} href={`/sites/${siteId}/issues`} />
          <StatCard
            label="Critical"
            value={counts.critical}
            href={`/sites/${siteId}/issues?severity=critical`}
          />
          <StatCard
            label="Warnings"
            value={counts.warning}
            href={`/sites/${siteId}/issues?severity=warning`}
          />
          <StatCard
            label="Resolved in 7 days"
            value={counts.resolved7d}
            hint={
              <>
                Last scan <Time iso={site.lastScanAt} />, next <Time iso={site.nextScanAt} />
              </>
            }
          />
        </StatGrid>
        <Card title="Monitors">
          <ul
            style={{
              listStyle: 'none',
              padding: 0,
              margin: 0,
              display: 'grid',
              gap: 8,
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            }}
          >
            {o.monitors.map((m) => (
              <li key={m.code}>
                <strong>{m.code}</strong>: {MONITOR_LABEL[m.status]}
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Checks in the last 7 days">
          <ActivityChart data={o.checks7d} />
        </Card>
        <Card title="Recent activity">
          {o.activity.length === 0 ? (
            <p>No data yet.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              {o.activity.map((a) => (
                <li
                  key={a.id}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
                >
                  {a.issueId ? (
                    <Link href={`/sites/${siteId}/issues/${a.issueId}`}>{a.text}</Link>
                  ) : (
                    a.text
                  )}
                  <Time iso={a.at} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Stack>
    </>
  );
}
