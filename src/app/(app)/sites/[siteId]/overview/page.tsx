import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Banner,
  CHECK_KIND_ICON,
  Card,
  EmptyState,
  Icon,
  LinkButton,
  PageHeader,
  ScoreRing,
  SeverityBar,
  Split,
  StatCard,
  StatGrid,
  Stack,
  Time,
  Timeline,
} from '@/ui';
import { getServices } from '@/app/_data';
import { ActivityChart } from './ActivityChart';
import { LiveRefresh } from './LiveRefresh';
import { RunScanButton } from './RunScanButton';
import styles from './overview.module.css';

const KIND_NAME: Record<string, string> = {
  URL: 'Broken pages and redirect loops',
  IMG: 'Missing or broken images',
  PRS: 'Products that must stay live',
  RDR: 'Redirect destinations and chains',
  SEO: 'Titles, descriptions, canonicals',
};

export const metadata: Metadata = { title: 'Overview' };

const MONITOR_LABEL = {
  active: 'Active',
  scanning: 'Scanning',
  paused: 'Paused',
  attention: 'Needs attention',
} as const;

export default async function OverviewPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { repo, scans } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  if (site.status === 'verified') {
    // Self-heal: a verified site with no monitors yet never had its first scan started.
    const p = await scans.getProgress(siteId).catch(() => null);
    if (p?.state === 'not_started') await scans.startFirstScan(siteId).catch(() => undefined);
  }
  const o = await repo.getOverview(siteId);
  if (!o) notFound();
  const { health, counts } = o;
  const needsAttention = o.monitors.filter((m) => m.status === 'attention');
  const stillScanning =
    site.status === 'verified' && o.monitors.some((m) => m.status === 'scanning');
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
  const info = Math.max(0, counts.active - counts.critical - counts.warning);
  const down = health.delta < 0;
  const headline =
    counts.critical > 0
      ? `${counts.critical} critical ${counts.critical === 1 ? 'issue needs' : 'issues need'} attention`
      : counts.active > 0
        ? `${counts.active} open ${counts.active === 1 ? 'issue' : 'issues'}, nothing critical`
        : 'Everything we check looks healthy';
  const tone = (t: string): 'crit' | 'ok' | 'info' =>
    /resolved|fixed|back|recover/i.test(t)
      ? 'ok'
      : /404|5\d\d|missing|disappear|critical/i.test(t)
        ? 'crit'
        : 'info';
  return (
    <>
      <LiveRefresh active={stillScanning} />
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
        <Card as="div">
          <div className={styles.hero}>
            <div className={styles.heroBg} aria-hidden />
            <div className={styles.heroBody}>
              <p className={styles.eyebrow}>Storefront health</p>
              <p className={styles.heroLine}>{headline}</p>
              <p style={{ margin: 0 }}>
                <span
                  className={`${styles.delta} ${health.delta === 0 ? styles.deltaFlat : down ? styles.deltaDown : styles.deltaUp}`}
                >
                  <Icon
                    name="arrow"
                    size={13}
                    strokeWidth={2.5}
                    style={{
                      transform:
                        health.delta === 0 ? 'none' : down ? 'rotate(45deg)' : 'rotate(-45deg)',
                    }}
                  />
                  {health.delta === 0
                    ? 'Unchanged'
                    : `${down ? 'Down' : 'Up'} ${Math.abs(health.delta)}`}{' '}
                  since yesterday
                </span>
              </p>
              <details className={styles.why}>
                <summary>Why this score</summary>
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
            </div>
            <div className={styles.heroRing}>
              <ScoreRing
                score={health.score}
                label={`Health score ${health.score} out of 100, ${delta}`}
              />
            </div>
          </div>
        </Card>
        <StatGrid>
          <StatCard
            label="Active issues"
            icon="issues"
            value={counts.active}
            href={`/sites/${siteId}/issues`}
            tone="accent"
          />
          <StatCard
            label="Critical"
            icon="critical"
            value={counts.critical}
            tone={counts.critical > 0 ? 'crit' : 'ok'}
            href={`/sites/${siteId}/issues?severity=critical`}
          />
          <StatCard
            label="Warnings"
            icon="warning"
            value={counts.warning}
            tone={counts.warning > 0 ? 'warn' : 'ok'}
            href={`/sites/${siteId}/issues?severity=warning`}
          />
          <StatCard
            label="Resolved in 7 days"
            icon="resolved"
            tone="ok"
            value={counts.resolved7d}
            hint={
              <>
                Last scan <Time iso={site.lastScanAt} />, next <Time iso={site.nextScanAt} />
              </>
            }
          />
        </StatGrid>
        <Split>
          <Stack>
            <Card title="Checks in the last 7 days">
              <ActivityChart data={o.checks7d} />
            </Card>
            <Card title="Recent activity">
              {o.activity.length === 0 ? (
                <p>No data yet.</p>
              ) : (
                <Timeline
                  items={o.activity.map((a) => ({
                    id: a.id,
                    at: a.at,
                    tone: tone(a.text),
                    icon:
                      tone(a.text) === 'ok'
                        ? 'check'
                        : tone(a.text) === 'crit'
                          ? 'critical'
                          : 'info',
                    text: a.issueId ? (
                      <Link
                        className={styles.activityLink}
                        href={`/sites/${siteId}/issues/${a.issueId}`}
                      >
                        {a.text}
                      </Link>
                    ) : (
                      a.text
                    ),
                  }))}
                />
              )}
            </Card>
          </Stack>
          <Stack>
            <Card title="Active issues by severity">
              <SeverityBar critical={counts.critical} warning={counts.warning} info={info} />
            </Card>
            <Card title="Monitors">
              <ul className={styles.monitors}>
                {o.monitors.map((m) => (
                  <li key={m.code} className={styles.monitor}>
                    <span className={styles.monIcon}>
                      <Icon name={CHECK_KIND_ICON[m.code] ?? 'check'} size={17} />
                    </span>
                    <span className={styles.monName}>
                      <strong>{m.code}</strong>
                      <small>{KIND_NAME[m.code] ?? ''}</small>
                    </span>
                    <span
                      className={`${styles.monState} ${m.status === 'attention' ? styles.monAttention : m.status === 'paused' ? styles.monPaused : ''}`}
                    >
                      {MONITOR_LABEL[m.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </Stack>
        </Split>
      </Stack>
    </>
  );
}
