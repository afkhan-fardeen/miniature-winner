import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, EmptyState, PageHeader, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { KINDS, SEVS, parseFilters } from './filters';
import { can } from '@/lib/auth';
import { IssuesTable } from './IssuesTable';
import { IssueFilters } from './IssueFilters';
import styles from './issues.module.css';

export const metadata: Metadata = { title: 'Issues' };

export default async function IssuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId } = await params;
  const f = parseFilters(await searchParams);
  const { repo } = await getServices();
  const [site, org] = await Promise.all([repo.getSite(siteId), repo.getOrg()]);
  if (!site) notFound();
  let result;
  try {
    result = await repo.listIssues(siteId, f);
  } catch {
    result = null;
  }
  const filtered = Boolean(f.kind || f.severity || f.q || (f.status && f.status !== 'active'));
  const qs = (page: number) => {
    const u = new URLSearchParams();
    if (f.kind) u.set('kind', f.kind);
    if (f.severity) u.set('severity', f.severity);
    if (f.status && f.status !== 'active') u.set('status', f.status);
    if (f.q) u.set('q', f.q);
    if (page > 1) u.set('page', String(page));
    const s = u.toString();
    return `/sites/${siteId}/issues${s ? `?${s}` : ''}`;
  };

  return (
    <>
      <PageHeader title="Issues" description={`Problems found on ${site.domain}.`} />
      <IssueFilters
        siteId={siteId}
        current={{ kind: f.kind, severity: f.severity, status: f.status, q: f.q }}
        kinds={KINDS}
        severities={SEVS}
      />

      {result === null ? (
        <Banner
          status="error"
          title="We couldn't load issues"
          description="Check your connection and reload the page."
        />
      ) : result.total === 0 ? (
        filtered ? (
          <EmptyState
            illustration="nomatch"
            title="No issues match these filters"
            action={<Link href={`/sites/${siteId}/issues`}>Clear filters</Link>}
          />
        ) : (
          <EmptyState title="No open issues" illustration="clear">
            Last checked <Time iso={site.lastScanAt} />.
          </EmptyState>
        )
      ) : (
        <>
          <IssuesTable
            siteId={siteId}
            rows={result.rows}
            total={result.total}
            canTriage={can(org.role, 'triage_issues')}
          />
          <nav aria-label="Pagination" className={styles.pager}>
            {result.page > 1 ? <Link href={qs(result.page - 1)}>Previous page</Link> : null}
            <span>
              Page {result.page} of {Math.max(1, Math.ceil(result.total / result.pageSize))}
            </span>
            {result.page * result.pageSize < result.total ? (
              <Link href={qs(result.page + 1)}>Next page</Link>
            ) : null}
          </nav>
        </>
      )}
    </>
  );
}
