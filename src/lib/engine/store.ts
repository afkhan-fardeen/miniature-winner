/** SQL the engine needs beyond src/lib/db/engine.ts (loads, snapshots, issue lookups). Engine role grants only. */
import { one, type Queryable } from '@/lib/db/queryable';
import type { CheckKind, IssueSeverity, IssueStatus, Json, ResourceKind } from '@/lib/db/types';
import type { SeoSnapshot } from './seo';

export interface CheckContext {
  check_id: string;
  kind: CheckKind;
  org_id: string;
  site_id: string;
  resource_id: string | null;
  enabled: boolean;
  last_outcome: string | null;
  last_run_at: Date | null;
  consecutive_failures: number;
  domain: string;
  site_status: string;
  settings: Json;
  plan: string | null;
  path: string | null;
  rkind: ResourceKind | null;
  source: string | null;
  watchlisted: boolean | null;
  state: string | null;
  monitored: boolean | null;
}

export async function loadCheck(db: Queryable, checkId: string): Promise<CheckContext | null> {
  return one<CheckContext>(
    db,
    `select c.id::text as check_id, c.kind::text as kind, c.org_id::text as org_id, c.site_id::text as site_id,
            c.resource_id::text as resource_id, c.enabled, c.last_outcome, c.last_run_at, c.consecutive_failures::int as consecutive_failures,
            s.domain, s.status::text as site_status, s.settings, e.plan::text as plan,
            r.url_path as path, r.kind::text as rkind, r.source::text as source, r.is_watchlisted as watchlisted,
            r.state::text as state, r.monitored
       from public.checks c
       join public.sites s on s.id = c.site_id
       left join public.entitlements e on e.org_id = c.org_id
       left join public.resources r on r.id = c.resource_id
      where c.id = $1::uuid`,
    [checkId],
  );
}

export async function loadAssets(
  db: Queryable,
  resourceId: string,
): Promise<{ src: string; position: number; host: string }[]> {
  const r = await db.query<{ src: string; position: number; host: string }>(
    `select image_url as src, position::int as position, host from public.resource_assets
      where resource_id = $1::uuid order by position, image_url limit 10`,
    [resourceId],
  );
  return r.rows;
}

export interface LastResult {
  outcome: string;
  observed: Json | null;
  checked_at: Date;
}

/** Most recent stored result for a check (suspect rows carry the first-attempt findings). */
export async function lastResult(db: Queryable, checkId: string): Promise<LastResult | null> {
  return one<LastResult>(
    db,
    `select outcome, observed, checked_at from public.check_results where check_id = $1::uuid order by checked_at desc, id desc limit 1`,
    [checkId],
  );
}

export async function setCheckRun(db: Queryable, checkId: string): Promise<void> {
  await db.query('update public.checks set last_run_at = now() where id = $1::uuid', [checkId]);
}

export async function dayStartPassed(db: Queryable, lastRunAt: Date | null): Promise<boolean> {
  if (!lastRunAt) return true;
  const r = await one<{ later: boolean }>(
    db,
    `select (($1::timestamptz at time zone 'utc')::date < (now() at time zone 'utc')::date) as later`,
    [lastRunAt],
  );
  return r?.later ?? true;
}

export interface ActiveIssue {
  id: string;
  fingerprint: string;
  severity: IssueSeverity;
  status: IssueStatus;
  consecutive_passes: number;
  updated_at: Date;
  evidence: { code?: string; check?: string; flags?: Record<string, boolean> } & Record<
    string,
    Json
  >;
}

/** Active issues produced by one check of one resource (site-level checks pass resourceId = null). */
export async function activeIssuesFor(
  db: Queryable,
  siteId: string,
  resourceId: string | null,
  kind: CheckKind,
): Promise<ActiveIssue[]> {
  const r = await db.query<ActiveIssue>(
    `select id::text as id, fingerprint, severity::text as severity, status::text as status,
            consecutive_passes::int as consecutive_passes, updated_at, evidence
       from public.issues
      where site_id = $1::uuid and resource_id is not distinct from $2::uuid
        and evidence->>'check' = $3::text and status in ('new', 'open', 'acknowledged')`,
    [siteId, resourceId, kind],
  );
  return r.rows;
}

export async function getIssue(
  db: Queryable,
  id: string,
): Promise<{
  status: IssueStatus;
  severity: IssueSeverity;
  reopened_count: number;
  resolved_at: Date | null;
} | null> {
  return one(
    db,
    `select status::text as status, severity::text as severity, reopened_count::int as reopened_count, resolved_at
       from public.issues where id = $1::uuid`,
    [id],
  );
}

export async function recentReopens(db: Queryable, issueId: string): Promise<Date[]> {
  const r = await db.query<{ created_at: Date }>(
    `select created_at from public.issue_events where issue_id = $1::uuid and event = 'reopened' and created_at > now() - interval '24 hours'`,
    [issueId],
  );
  return r.rows.map((x) => x.created_at);
}

export async function latestSeoSnapshots(
  db: Queryable,
  resourceId: string,
  limit = 5,
): Promise<(SeoSnapshot & { content_hash: string; captured_at: Date })[]> {
  const r = await db.query<{
    title: string | null;
    meta_description: string | null;
    canonical_url: string | null;
    robots: string | null;
    content_hash: string;
    captured_at: Date;
  }>(
    `select title, meta_description, canonical_url, robots, content_hash, captured_at
       from public.seo_snapshots where resource_id = $1::uuid order by captured_at desc, id limit $2::int`,
    [resourceId, limit],
  );
  return r.rows.map((x) => ({
    title: x.title,
    description: x.meta_description,
    canonical: x.canonical_url,
    robots: x.robots ? x.robots.split(',').filter(Boolean) : [],
    content_hash: x.content_hash,
    captured_at: x.captured_at,
  }));
}

export async function insertSeoSnapshot(
  db: Queryable,
  c: { orgId: string; siteId: string; resourceId: string },
  snap: SeoSnapshot,
  hash: string,
): Promise<void> {
  await db.query(
    `insert into public.seo_snapshots (resource_id, site_id, org_id, title, meta_description, canonical_url, robots, content_hash)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)`,
    [
      c.resourceId,
      c.siteId,
      c.orgId,
      snap.title,
      snap.description,
      snap.canonical,
      snap.robots.join(','),
      hash,
    ],
  );
}

export async function latestRedirectSnapshot(
  db: Queryable,
  resourceId: string,
): Promise<{ destination_path: string | null; hops: number } | null> {
  return one(
    db,
    `select destination_path, hops::int as hops from public.redirect_snapshots
      where resource_id = $1::uuid order by captured_at desc, id limit 1`,
    [resourceId],
  );
}

export async function insertRedirectSnapshot(
  db: Queryable,
  c: { orgId: string; siteId: string; resourceId: string },
  sourcePath: string,
  destination: string | null,
  hops: number,
  chain: Json,
): Promise<void> {
  await db.query(
    `insert into public.redirect_snapshots (resource_id, site_id, org_id, source_path, destination_path, hops, chain)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::smallint, $7::jsonb)`,
    [c.resourceId, c.siteId, c.orgId, sourcePath, destination, hops, JSON.stringify(chain)],
  );
}

/** Confirmation attempt numbers must be unique per check for the dedupe key, so they carry a 1-minute bucket: bucket*10 + attempt. */
export function confirmKey(attempt: number, now: Date): number {
  return Math.floor(now.getTime() / 60_000) * 10 + Math.min(attempt, 9);
}
export function parseConfirmAttempt(dedupeKey: string): number | null {
  const m = /:confirm:(\d+)$/.exec(dedupeKey);
  return m ? Number(m[1]) % 10 : null;
}

export async function entitlementPlan(db: Queryable, orgId: string): Promise<string | null> {
  const r = await one<{ plan: string }>(
    db,
    'select plan::text as plan from public.entitlements where org_id = $1::uuid',
    [orgId],
  );
  return r?.plan ?? null;
}
