import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  Banner,
  Card,
  DiffView,
  Icon,
  type IconName,
  KeyValue,
  KindTag,
  Split,
  Timeline,
  type TimelineEntry,
  PageHeader,
  SeverityBadge,
  Stack,
  StatusPill,
  Time,
} from '@/ui';
import { getServices } from '@/app/_data';
import { can } from '@/lib/auth';
import { IssueActions } from './IssueActions';
import styles from './detail.module.css';

export const metadata: Metadata = { title: 'Issue' };

export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ siteId: string; issueId: string }>;
}) {
  const { siteId, issueId } = await params;
  const { repo } = await getServices();
  const [site, issue, org] = await Promise.all([
    repo.getSite(siteId),
    repo.getIssue(siteId, issueId),
    repo.getOrg(),
  ]);
  // RLS hides other tenants' rows: a miss is a 404 with no data (E2E-07).
  if (!site || !issue) notFound();
  const storefrontUrl = `https://${site.domain}${issue.resourcePath}`;

  const evidence = issue.evidenceExpired ? null : issue.evidence;
  const tl = (items: { at: string; text: string }[], icon: IconName): TimelineEntry[] =>
    items.map((h, i) => ({ id: `${h.at}-${i}`, at: h.at, text: h.text, icon }));
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Issues', href: `/sites/${siteId}/issues` }, { label: issue.title }]}
        title={issue.title}
        description={
          <span className={styles.meta}>
            <KindTag kind={issue.kind} />
            <span className={styles.path}>{issue.resourcePath}</span>
          </span>
        }
        actions={
          <>
            <SeverityBadge severity={issue.severity} />
            <StatusPill status={issue.status} reopened={issue.reopened} />
          </>
        }
      />
      <Stack>
        <IssueActions
          siteId={siteId}
          issueId={issue.id}
          resourceId={issue.resourceId}
          status={issue.status}
          kind={issue.kind}
          isWatchlisted={issue.isWatchlisted}
          storefrontUrl={storefrontUrl}
          canTriage={can(org.role, 'triage_issues')}
          canWatch={can(org.role, 'edit_watchlist')}
        />
        <Split>
          <Stack>
            <Card title="What happened">
              <p style={{ margin: '0 0 12px' }}>
                First detected <Time iso={issue.firstDetectedAt} />, last detected{' '}
                <Time iso={issue.lastDetectedAt} />.
              </p>
              {issue.why ? (
                <div className={styles.callout}>
                  <Icon name="info" size={18} />
                  <p>
                    <strong>Why it matters</strong>
                    {issue.why}
                  </p>
                </div>
              ) : null}
              {issue.suggestion ? (
                <div className={`${styles.callout} ${styles.suggest}`}>
                  <Icon name="check" size={18} />
                  <p>
                    <strong>Suggested action</strong>
                    {issue.suggestion}
                  </p>
                </div>
              ) : null}
            </Card>
            {issue.before !== undefined && issue.after !== undefined ? (
              <Card title="Before and after">
                <DiffView before={issue.before} after={issue.after} />
                {issue.kind === 'SEO' ? (
                  <div className={styles.serp} aria-hidden>
                    <span className={styles.serpUrl}>
                      {site.domain}
                      {issue.resourcePath}
                    </span>
                    <span className={styles.serpTitle}>{issue.after || issue.before}</span>
                  </div>
                ) : null}
              </Card>
            ) : null}
            <Card title="Evidence">
              {issue.evidenceExpired ? (
                <Banner status="info" title="Evidence expired after the retention period" />
              ) : evidence && evidence.length === 0 ? (
                <p>No evidence recorded.</p>
              ) : (
                <KeyValue
                  items={(evidence ?? []).map((e) => ({ label: e.label, value: e.value }))}
                />
              )}
            </Card>
          </Stack>
          <Stack>
            <Card title="Attempts">
              {issue.attempts.length === 0 ? (
                <p>No attempts recorded.</p>
              ) : (
                <Timeline
                  items={issue.attempts.map((a, i) => ({
                    id: `${a.at}-${i}`,
                    at: a.at,
                    text: a.result,
                    icon: /ok|200|pass/i.test(a.result) ? 'check' : 'critical',
                    tone: /ok|200|pass/i.test(a.result) ? 'ok' : 'crit',
                  }))}
                />
              )}
            </Card>
            <Card title="History">
              <Timeline items={tl(issue.history, 'clock')} />
            </Card>
          </Stack>
        </Split>
      </Stack>
      <div className={styles.endSpace} aria-hidden />
    </>
  );
}
