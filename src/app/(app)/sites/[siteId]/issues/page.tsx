import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, Button, EmptyState, PageHeader, Select, Input, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { KINDS, SEVS, parseFilters } from './filters';
import { can } from '@/lib/auth';
import { IssuesTable } from './IssuesTable';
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

  const chipHref = (sev: string) => {
    const u = new URLSearchParams();
    if (f.kind) u.set('kind', f.kind);
    if (sev) u.set('severity', sev);
    if (f.status && f.status !== 'active') u.set('status', f.status);
    if (f.q) u.set('q', f.q);
    const qs2 = u.toString();
    return `/sites/${siteId}/issues${qs2 ? `?${qs2}` : ''}`;
  };

  return (
    <>
      <PageHeader title="Issues" description={`Problems found on ${site.domain}.`} />
      <div className={styles.toolbar}>
        <nav aria-label="Severity" className={styles.chips}>
          {[['', 'All severities'], ...SEVS.map((s) => [s, s[0]!.toUpperCase() + s.slice(1)])].map(
            ([v, label]) => (
              <Link
                key={v}
                href={chipHref(v!)}
                className={`${styles.chip} ${(f.severity ?? '') === v ? styles.chipOn : ''}`}
                aria-current={(f.severity ?? '') === v ? 'true' : undefined}
              >
                {label}
              </Link>
            ),
          )}
        </nav>
        <form method="get" role="search" aria-label="Filter issues" className={styles.filters}>
          {f.severity ? <input type="hidden" name="severity" value={f.severity} /> : null}
          <Select
            label="Kind"
            name="kind"
            defaultValue={f.kind ?? ''}
            options={[
              { value: '', label: 'All kinds' },
              ...KINDS.map((k) => ({ value: k, label: k })),
            ]}
          />
          <Select
            label="Status"
            name="status"
            defaultValue={f.status ?? 'active'}
            options={[
              { value: 'active', label: 'New, open and acknowledged' },
              { value: 'new', label: 'New' },
              { value: 'open', label: 'Open' },
              { value: 'acknowledged', label: 'Acknowledged' },
              { value: 'resolved', label: 'Resolved' },
              { value: 'ignored', label: 'Ignored' },
              { value: 'all', label: 'All' },
            ]}
          />
          <Input label="Path contains" name="q" type="search" defaultValue={f.q} />
          <Button type="submit" label="Apply filters" variant="primary" />
        </form>
        {filtered ? <Link href={`/sites/${siteId}/issues`}>Clear filters</Link> : null}
      </div>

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
