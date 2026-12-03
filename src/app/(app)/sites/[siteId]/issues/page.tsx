import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, Button, EmptyState, PageHeader, Select, Input, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { KINDS, SEVS, parseFilters } from './filters';
import { can } from '@/lib/auth';
import { IssuesTable } from './IssuesTable';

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
      <form
        method="get"
        role="search"
        aria-label="Filter issues"
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'end',
          marginBlockEnd: 16,
        }}
      >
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
          label="Severity"
          name="severity"
          defaultValue={f.severity ?? ''}
          options={[
            { value: '', label: 'All severities' },
            ...SEVS.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) })),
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
        {filtered ? <Link href={`/sites/${siteId}/issues`}>Clear filters</Link> : null}
      </form>

      {result === null ? (
        <Banner
          status="error"
          title="We couldn't load issues"
          description="Check your connection and reload the page."
        />
      ) : result.total === 0 ? (
        filtered ? (
          <EmptyState
            title="No issues match these filters"
            action={<Link href={`/sites/${siteId}/issues`}>Clear filters</Link>}
          />
        ) : (
          <EmptyState title="No open issues">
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
          <nav
            aria-label="Pagination"
            style={{ display: 'flex', gap: 12, marginBlockStart: 16, alignItems: 'center' }}
          >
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
