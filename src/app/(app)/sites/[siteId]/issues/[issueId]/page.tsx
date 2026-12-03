import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  Banner,
  Card,
  DiffView,
  KindTag,
  PageHeader,
  SeverityBadge,
  Stack,
  StatusPill,
  Time,
} from '@/ui';
import { getServices } from '@/app/_data';
import { can } from '@/lib/auth';
import { IssueActions } from './IssueActions';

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

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Issues', href: `/sites/${siteId}/issues` }, { label: issue.title }]}
        title={issue.title}
        description={
          <>
            <KindTag kind={issue.kind} /> {issue.resourcePath}
          </>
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
        <Card title="What happened">
          <p>
            First detected <Time iso={issue.firstDetectedAt} />, last detected{' '}
            <Time iso={issue.lastDetectedAt} />.
          </p>
          {issue.why ? <p>Why it matters: {issue.why}</p> : null}
          {issue.suggestion ? <p>Suggested action: {issue.suggestion}</p> : null}
        </Card>
        {issue.before !== undefined && issue.after !== undefined ? (
          <Card title="Before and after">
            <DiffView before={issue.before} after={issue.after} />
          </Card>
        ) : null}
        <Card title="Evidence">
          {issue.evidenceExpired ? (
            <Banner status="info" title="Evidence expired after the retention period" />
          ) : issue.evidence.length === 0 ? (
            <p>No evidence recorded.</p>
          ) : (
            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: 'auto 1fr',
                gap: '6px 16px',
                margin: 0,
              }}
            >
              {issue.evidence.map((e) => (
                <div key={e.label} style={{ display: 'contents' }}>
                  <dt style={{ fontWeight: 600 }}>{e.label}</dt>
                  <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{e.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
        <Card title="Attempts">
          {issue.attempts.length === 0 ? (
            <p>No attempts recorded.</p>
          ) : (
            <ol>
              {issue.attempts.map((a) => (
                <li key={a.at}>
                  <Time iso={a.at} />: {a.result}
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card title="History">
          <ol>
            {issue.history.map((h) => (
              <li key={h.at + h.text}>
                <Time iso={h.at} />: {h.text}
              </li>
            ))}
          </ol>
        </Card>
      </Stack>
    </>
  );
}
