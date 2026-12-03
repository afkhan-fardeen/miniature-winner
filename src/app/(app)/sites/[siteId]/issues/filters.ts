import type { CheckCode, IssueFilters } from '@/app/_data';

export const KINDS = ['URL', 'IMG', 'PRS', 'RDR', 'SEO'] as const;
export const SEVS = ['critical', 'warning', 'info'] as const;
export const STATUSES = [
  'active',
  'new',
  'open',
  'acknowledged',
  'resolved',
  'ignored',
  'all',
] as const;

export function parseFilters(sp: Record<string, string | string[] | undefined>): IssueFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : (sp[k] as string | undefined));
  const kind = one('kind');
  const severity = one('severity');
  const status = one('status');
  const page = Number.parseInt(one('page') ?? '1', 10);
  return {
    kind: KINDS.includes(kind as CheckCode) ? (kind as CheckCode) : undefined,
    severity: SEVS.includes(severity as (typeof SEVS)[number])
      ? (severity as (typeof SEVS)[number])
      : undefined,
    status: STATUSES.includes(status as (typeof STATUSES)[number])
      ? (status as IssueFilters['status'])
      : 'active',
    q: (one('q') ?? '').slice(0, 100) || undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}
