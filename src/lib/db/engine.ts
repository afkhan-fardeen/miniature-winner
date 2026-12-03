/**
 * Engine-role repository: the queue, politeness, results and issue upserts used by the tick and worker routes.
 * Every function takes a Queryable (pool or transaction client) connected as the `engine` role.
 * Authorisation here is by construction: callers pass site_id/org_id taken from a claimed job row, never from a payload.
 */
import { one, type Queryable } from './queryable';
import type {
  AlertChannel,
  AlertKind,
  CheckOutcome,
  CheckKind,
  IssueRow,
  IssueSeverity,
  IssueType,
  JobRow,
  Json,
} from './types';

export const DEFAULT_SITE_CAP = 2;
export const CLAIM_BATCH = 25;
export const REOPEN_WINDOW_DAYS = 30; // 04-engine.md REOPEN_WINDOW_D

/** Tick step 2: turn due checks into jobs. Returns the number of jobs inserted. */
export async function enqueueDueChecks(db: Queryable, limit = 5000): Promise<number> {
  const r = await one<{ n: number }>(db, 'select public.enqueue_due_checks($1::int) as n', [limit]);
  return r?.n ?? 0;
}

const JOB_COLUMNS = `id::text as id, org_id, site_id, check_id, kind, host, payload, dedupe_key, status, attempts::int as attempts,
  max_attempts::int as max_attempts, priority::int as priority, run_after, locked_by, locked_until, last_error, created_at, finished_at`;

/** Lease up to `limit` jobs honouring the per-site cap. Leases last 60 s; extend with extendLease for long jobs. */
export async function claimJobs(
  db: Queryable,
  worker: string,
  limit = CLAIM_BATCH,
  siteCap = DEFAULT_SITE_CAP,
): Promise<JobRow[]> {
  const r = await db.query<JobRow>(
    `select ${JOB_COLUMNS} from public.claim_jobs($1::int, $2::text, $3::int)`,
    [limit, worker, siteCap],
  );
  return r.rows;
}

export async function completeJob(db: Queryable, jobId: string, worker: string): Promise<boolean> {
  const r = await one<{ ok: boolean }>(
    db,
    'select public.complete_job($1::bigint, $2::text) as ok',
    [jobId, worker],
  );
  return r?.ok ?? false;
}

/** Returns the job's new status ('queued' with backoff, or 'dead'), or null if this worker no longer holds the lease. */
export async function failJob(
  db: Queryable,
  jobId: string,
  worker: string,
  error: string,
): Promise<'queued' | 'dead' | null> {
  const r = await one<{ s: 'queued' | 'dead' | null }>(
    db,
    'select public.fail_job($1::bigint, $2::text, $3::text) as s',
    [jobId, worker, error],
  );
  return r?.s ?? null;
}

export async function extendLease(
  db: Queryable,
  jobId: string,
  worker: string,
  seconds = 60,
): Promise<boolean> {
  const r = await one<{ ok: boolean }>(
    db,
    'select public.extend_lease($1::bigint, $2::text, $3::int) as ok',
    [jobId, worker, seconds],
  );
  return r?.ok ?? false;
}

/** First failure: queue a confirmation job (idempotent per check and attempt). Returns the job id or null if it already exists. */
export async function enqueueConfirmation(
  db: Queryable,
  checkId: string,
  attemptNo: number,
  delaySeconds = 60,
): Promise<string | null> {
  const r = await one<{ id: string | null }>(
    db,
    'select public.enqueue_confirmation($1::uuid, $2::int, $3::int)::text as id',
    [checkId, attemptNo, delaySeconds],
  );
  return r?.id ?? null;
}

/** Politeness slot: returns the instant (Date) at which this caller may fire. Sleep until then. */
export async function reserveThrottleSlot(
  db: Queryable,
  host: string,
  spacingMs = 250,
): Promise<Date> {
  const r = await one<{ t: Date | string }>(
    db,
    'select public.reserve_throttle_slot($1::text, $2::int) as t',
    [host, spacingMs],
  );
  if (!r) throw new Error('reserve_throttle_slot returned no row');
  return new Date(r.t);
}

export async function penalizeHost(
  db: Queryable,
  host: string,
  retryAfterSeconds = 60,
): Promise<void> {
  await db.query('select public.penalize_host($1::text, $2::int)', [host, retryAfterSeconds]);
}

export async function recordHealthy(db: Queryable, host: string): Promise<void> {
  await db.query('select public.record_healthy($1::text)', [host]);
}

export interface CheckResultInput {
  orgId: string;
  siteId: string;
  checkId: string;
  resourceId?: string | null;
  jobId?: string | null;
  attempt: number;
  outcome: CheckOutcome;
  httpStatus?: number | null;
  responseMs?: number | null;
  finalUrl?: string | null;
  redirectChain?: Json | null;
  errorCode?: string | null;
  observed?: Json | null;
}

/** Stores a result row once per (job, attempt). Returns the new id, or null when this attempt was already recorded. */
export async function insertCheckResult(
  db: Queryable,
  i: CheckResultInput,
): Promise<string | null> {
  const r = await one<{ id: string | null }>(
    db,
    `select public.insert_check_result($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::bigint, $6::int, $7::text,
       $8::int, $9::int, $10::text, $11::jsonb, $12::text, $13::jsonb)::text as id`,
    [
      i.orgId,
      i.siteId,
      i.checkId,
      i.resourceId ?? null,
      i.jobId ?? null,
      i.attempt,
      i.outcome,
      i.httpStatus ?? null,
      i.responseMs ?? null,
      i.finalUrl ?? null,
      JSON.stringify(i.redirectChain ?? null),
      i.errorCode ?? null,
      JSON.stringify(i.observed ?? null),
    ],
  );
  return r?.id ?? null;
}

/** OK runs only update the check summary and the daily rollup (no result row). */
export async function updateCheckSummary(
  db: Queryable,
  checkId: string,
  s: { outcome: CheckOutcome; httpStatus?: number | null },
): Promise<void> {
  await db.query(
    `update public.checks set last_run_at = now(), last_outcome = $2::text, last_http_status = $3::int,
       consecutive_failures = case when $2::text in ('ok') then 0 else consecutive_failures + 1 end
     where id = $1::uuid`,
    [checkId, s.outcome, s.httpStatus ?? null],
  );
}

export async function bumpDailyStats(
  db: Queryable,
  s: {
    siteId: string;
    orgId: string;
    kind: CheckKind;
    runs: number;
    failures: number;
    p95Ms?: number | null;
  },
): Promise<void> {
  await db.query(
    `insert into public.check_daily_stats (site_id, org_id, kind, day, runs, failures, p95_ms)
     values ($1::uuid, $2::uuid, $3::check_kind, (now() at time zone 'utc')::date, $4::int, $5::int, $6::int)
     on conflict (site_id, kind, day) do update set
       runs = public.check_daily_stats.runs + excluded.runs,
       failures = public.check_daily_stats.failures + excluded.failures,
       p95_ms = coalesce(excluded.p95_ms, public.check_daily_stats.p95_ms)`,
    [s.siteId, s.orgId, s.kind, s.runs, s.failures, s.p95Ms ?? null],
  );
}

const SEVERITY_RANK: Record<IssueSeverity, number> = { info: 0, warning: 1, critical: 2 };

export interface DetectionInput {
  orgId: string;
  siteId: string;
  resourceId?: string | null;
  issueType: IssueType;
  severity: IssueSeverity;
  fingerprint: string;
  title: string;
  evidence?: Json;
}
export interface DetectionOutcome {
  issueId: string;
  kind: 'created' | 'redetected' | 'reopened';
  severityRaised: boolean;
}

/**
 * Confirmed failure -> issue. One active row per (site, fingerprint):
 *  1. an active issue is updated (detection_count + 1, severity only ever raised);
 *  2. otherwise a resolved issue inside the reopen window is reopened (reopened_count + 1);
 *  3. otherwise a new issue is created.
 * Run inside a transaction together with the alert enqueue so they commit atomically (02-architecture step 9).
 * Concurrent workers are safe: the partial unique index turns the race into the upsert path.
 */
export async function recordDetection(
  db: Queryable,
  d: DetectionInput,
  reopenWindowDays = REOPEN_WINDOW_DAYS,
): Promise<DetectionOutcome> {
  const reopened = await one<{ id: string }>(
    db,
    `update public.issues set status = 'open', last_detected_at = now(), detection_count = detection_count + 1,
       consecutive_passes = 0, severity = greatest(severity, $3::issue_severity), evidence = $4::jsonb
     where id = (select i.id from public.issues i
                  where i.site_id = $1::uuid and i.fingerprint = $2::text and i.status = 'resolved'
                    and i.resolved_at > now() - make_interval(days => $5::int)
                    and not exists (select 1 from public.issues a where a.site_id = i.site_id and a.fingerprint = i.fingerprint
                                      and a.status in ('new', 'open', 'acknowledged', 'ignored'))
                  order by i.resolved_at desc limit 1)
     returning id`,
    [d.siteId, d.fingerprint, d.severity, JSON.stringify(d.evidence ?? {}), reopenWindowDays],
  );
  if (reopened) return { issueId: reopened.id, kind: 'reopened', severityRaised: false };

  const up = await one<{
    id: string;
    inserted: boolean;
    prev: IssueSeverity | null;
    now: IssueSeverity;
  }>(
    db,
    `with prev as (
       select severity from public.issues
        where site_id = $2::uuid and fingerprint = $6::text and status in ('new', 'open', 'acknowledged', 'ignored')
     )
     insert into public.issues (org_id, site_id, resource_id, issue_type, severity, fingerprint, title, evidence)
     values ($1::uuid, $2::uuid, $3::uuid, $4::text, $5::issue_severity, $6::text, $7::text, $8::jsonb)
     on conflict (site_id, fingerprint) where status in ('new', 'open', 'acknowledged', 'ignored')
     do update set last_detected_at = now(), detection_count = public.issues.detection_count + 1,
       consecutive_passes = 0, severity = greatest(public.issues.severity, excluded.severity),
       evidence = excluded.evidence
     returning id, (xmax = 0) as inserted, (select severity::text from prev) as prev, severity::text as now`,
    [
      d.orgId,
      d.siteId,
      d.resourceId ?? null,
      d.issueType,
      d.severity,
      d.fingerprint,
      d.title,
      JSON.stringify(d.evidence ?? {}),
    ],
  );
  if (!up) throw new Error('issue upsert returned no row');
  const raised = !up.inserted && up.prev !== null && SEVERITY_RANK[up.now] > SEVERITY_RANK[up.prev];
  return { issueId: up.id, kind: up.inserted ? 'created' : 'redetected', severityRaised: raised };
}

/** New -> Open once the first alert has been queued (the only transition out of New, ISS-03). */
export async function markIssueOpen(db: Queryable, issueId: string): Promise<boolean> {
  const r = await one<{ id: string }>(
    db,
    `update public.issues set status = 'open' where id = $1::uuid and status = 'new' returning id`,
    [issueId],
  );
  return r !== null;
}

/** A passing check against an active issue: count passes and auto-resolve after `passesRequired` (RESOLVE_PASSES). */
export async function recordPass(
  db: Queryable,
  siteId: string,
  fingerprint: string,
  passesRequired = 2,
): Promise<'resolved' | 'counting' | 'none'> {
  const r = await one<{ status: IssueRow['status']; consecutive_passes: number }>(
    db,
    `update public.issues set consecutive_passes = consecutive_passes + 1, updated_at = now()
      where site_id = $1::uuid and fingerprint = $2::text and status in ('open', 'acknowledged')
      returning status, consecutive_passes`,
    [siteId, fingerprint],
  );
  if (!r) return 'none';
  if (r.consecutive_passes < passesRequired) return 'counting';
  await db.query(
    `update public.issues set status = 'resolved' where site_id = $1::uuid and fingerprint = $2::text and status in ('open', 'acknowledged')`,
    [siteId, fingerprint],
  );
  return 'resolved';
}

export interface AlertInput {
  orgId: string;
  siteId?: string | null;
  issueId?: string | null;
  channel: AlertChannel;
  kind: AlertKind;
  /** `issue_id:event:cooldown_bucket`; unique, so a repeat inside the cooldown is a no-op. */
  dedupeKey: string;
  payload?: Json;
}

/** Returns true when a new outbox row was created, false when the dedupe key already existed. */
export async function enqueueAlert(db: Queryable, a: AlertInput): Promise<boolean> {
  const r = await one<{ id: string }>(
    db,
    `insert into public.alerts_outbox (org_id, site_id, issue_id, channel, kind, dedupe_key, payload)
     values ($1::uuid, $2::uuid, $3::uuid, $4::alert_channel, $5::alert_kind, $6::text, $7::jsonb)
     on conflict (dedupe_key) do nothing returning id`,
    [
      a.orgId,
      a.siteId ?? null,
      a.issueId ?? null,
      a.channel,
      a.kind,
      a.dedupeKey,
      JSON.stringify(a.payload ?? {}),
    ],
  );
  return r !== null;
}

/** Claim a batch of pending alerts for sending (skip locked so overlapping ticks never double-send). */
export async function claimPendingAlerts(
  db: Queryable,
  limit = 100,
): Promise<{ id: string; org_id: string; dedupe_key: string; kind: AlertKind; payload: Json }[]> {
  const r = await db.query<{
    id: string;
    org_id: string;
    dedupe_key: string;
    kind: AlertKind;
    payload: Json;
  }>(
    `update public.alerts_outbox set status = 'sending', attempts = attempts + 1
      where id in (select id from public.alerts_outbox
                    where status = 'pending' and channel = 'email' and next_attempt_at <= now()
                    order by next_attempt_at limit $1::int for update skip locked)
      returning id, org_id, dedupe_key, kind, payload`,
    [limit],
  );
  return r.rows;
}

export async function writeAudit(
  db: Queryable,
  e: {
    orgId?: string | null;
    actorType: 'system' | 'service';
    action: string;
    targetType?: string;
    targetId?: string;
    data?: Json;
  },
): Promise<void> {
  await db.query(
    `insert into public.audit_log (org_id, actor_type, action, target_type, target_id, data)
     values ($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::jsonb)`,
    [
      e.orgId ?? null,
      e.actorType,
      e.action,
      e.targetType ?? null,
      e.targetId ?? null,
      JSON.stringify(e.data ?? {}),
    ],
  );
}
