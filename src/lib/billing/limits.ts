/**
 * Site-limit enforcement after a downgrade (BIL-07). Engine-role functions: billing cannot touch sites.
 * Nothing is deleted. Sites over the cap are paused, most recently added first, only after the 7-day notice window.
 */
import type { Queryable } from '@/lib/db/queryable';

export interface ExcessSite {
  id: string;
  domain: string;
}

/** Sites beyond the org's max_sites, newest first (these are the ones that will be paused). */
export async function listExcessSites(db: Queryable, orgId: string): Promise<ExcessSite[]> {
  const r = await db.query<ExcessSite>(
    `select s.id, s.domain from (
        select id, domain, row_number() over (order by created_at asc, id asc) as rn
          from public.sites where org_id = $1::uuid and status in ('verified', 'pending_verification') and deleted_at is null) s
      join public.entitlements e on e.org_id = $1::uuid
      where s.rn > e.max_sites order by s.rn desc`,
    [orgId],
  );
  return r.rows;
}

/** Pauses excess sites whose entitlement changed more than `noticeDays` ago. Returns the paused site ids. */
export async function enforceSiteLimits(
  db: Queryable,
  now: Date,
  noticeDays = 7,
): Promise<string[]> {
  const r = await db.query<{ id: string }>(
    `update public.sites set status = 'paused'
      where id in (
        select s.id from (
          select id, org_id, row_number() over (partition by org_id order by created_at asc, id asc) as rn
            from public.sites where status in ('verified', 'pending_verification') and deleted_at is null) s
        join public.entitlements e on e.org_id = s.org_id
        where s.rn > e.max_sites and e.state <> 'restricted' and e.updated_at <= $1::timestamptz)
      returning id`,
    [new Date(now.getTime() - noticeDays * 86_400_000).toISOString()],
  );
  return r.rows.map((x) => x.id);
}
