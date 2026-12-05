import { engineDb } from '@/lib/db';
import type { Queryable } from '@/lib/db/queryable';
import type { IssueSeverity } from '@/lib/db/types';
import type { EngineDeps } from './deps';
import { emitAlert } from './issues';
import { escalationDue } from './lifecycle';
import { workersFor } from './schedule';

/** Implemented by the notifications module (A4): claim pending alerts, send, write status back. */
export interface OutboxDrain {
  drain(opts: {
    limit: number;
    now: Date;
  }): Promise<{ sent: number; failed: number; suppressed?: number }>;
}

export interface TickOptions {
  drain?: OutboxDrain;
  /** Start `count` worker invocations (the route uses after() plus an internal POST). */
  spawn?: (count: number) => void | Promise<void>;
  enqueueLimit?: number;
}

export interface TickSummary {
  skipped?: 'lock_held';
  enqueued: number;
  promoted: number;
  unignored: number;
  escalated: number;
  queued: number;
  workers: number;
  drain?: { sent: number; failed: number; suppressed?: number } | { error: string };
}

const LOCK_KEY = 'klyroo.tick';

/** Ignored issues whose ignore_until has passed become Open again with one alert (ISS-08). */
async function unignoreExpired(tx: Queryable, deps: EngineDeps): Promise<number> {
  const r = await tx.query<{
    id: string;
    org_id: string;
    site_id: string;
    severity: IssueSeverity;
    title: string;
    code: string | null;
    domain: string;
    path: string | null;
  }>(
    `with u as (update public.issues set status = 'open' where status = 'ignored' and ignored_until is not null and ignored_until <= now()
       returning id, org_id, site_id, resource_id, severity, title, evidence)
     select u.id::text as id, u.org_id::text as org_id, u.site_id::text as site_id, u.severity::text as severity, u.title,
            u.evidence->>'code' as code, s.domain, r.url_path as path
       from u join public.sites s on s.id = u.site_id left join public.resources r on r.id = u.resource_id`,
  );
  const now = deps.now();
  for (const i of r.rows) {
    await emitAlert(
      tx,
      {
        orgId: i.org_id,
        siteId: i.site_id,
        resourceId: null,
        domain: i.domain,
        path: i.path,
        important: true,
        check: 'url',
        overrides: {},
      },
      i.id,
      'reopened',
      i.severity,
      now,
      { code: i.code ?? 'unknown', title: i.title },
    );
  }
  return r.rows.length;
}

async function promoteNew(tx: Queryable, hours: number): Promise<number> {
  const r = await tx.query<{ id: string }>(
    `update public.issues set status = 'open' where status = 'new' and created_at <= now() - make_interval(hours => $1::int) returning id::text as id`,
    [hours],
  );
  return r.rows.length;
}

async function escalate(tx: Queryable, deps: EngineDeps): Promise<number> {
  const now = deps.now();
  const r = await tx.query<{
    id: string;
    org_id: string;
    site_id: string;
    resource_id: string | null;
    severity: IssueSeverity;
    title: string;
    first: Date;
    sent: number;
    domain: string;
    path: string | null;
    code: string | null;
  }>(
    `select i.id::text as id, i.org_id::text as org_id, i.site_id::text as site_id, i.resource_id::text as resource_id,
            i.severity::text as severity, i.title, i.first_detected_at as first, s.domain, r.url_path as path, i.evidence->>'code' as code,
            (select count(*)::int from public.alerts_outbox a where a.issue_id = i.id and a.channel = 'email' and a.dedupe_key like i.id::text || ':escalated:%') as sent
       from public.issues i join public.sites s on s.id = i.site_id left join public.resources r on r.id = i.resource_id
      where i.severity = 'critical' and i.status in ('new', 'open') and i.first_detected_at <= now() - interval '24 hours'`,
  );
  let n = 0;
  for (const i of r.rows) {
    if (!escalationDue(i.severity, i.first, i.sent, now, deps.cfg)) continue;
    const created = await emitAlert(
      tx,
      {
        orgId: i.org_id,
        siteId: i.site_id,
        resourceId: i.resource_id,
        domain: i.domain,
        path: i.path,
        important: true,
        check: 'url',
        overrides: {},
      },
      i.id,
      'escalated',
      i.severity,
      now,
      { code: i.code ?? 'unknown', title: i.title },
      { n: i.sent + 1 },
    );
    if (created) n++;
  }
  return n;
}

/**
 * Tick (every minute): advisory lock, enqueue due checks, promote and escalate issues, heartbeat, then
 * outbox drain and worker fan-out. Overlapping ticks do nothing (SCH-02).
 */
export async function runTick(deps: EngineDeps, opts: TickOptions = {}): Promise<TickSummary> {
  const res = await deps.db.transaction(async (tx) => {
    const lock = await tx.query<{ ok: boolean }>(
      `select pg_try_advisory_xact_lock(hashtext($1::text)) as ok`,
      [LOCK_KEY],
    );
    if (!lock.rows[0]?.ok) return null;
    const enqueued = await engineDb.enqueueDueChecks(tx, opts.enqueueLimit ?? 5000);
    const promoted = await promoteNew(tx, deps.cfg.NEW_TO_OPEN_H);
    const unignored = await unignoreExpired(tx, deps);
    const escalated = await escalate(tx, deps);
    await tx.query(
      `insert into public.system_flags (key, value) values ('tick.heartbeat', to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now()`,
    );
    const q = await tx.query<{ n: number }>(
      `select count(*)::int as n from public.jobs where status = 'queued' and run_after <= now()`,
    );
    return { enqueued, promoted, unignored, escalated, queued: q.rows[0]?.n ?? 0 };
  });
  if (!res)
    return {
      skipped: 'lock_held',
      enqueued: 0,
      promoted: 0,
      unignored: 0,
      escalated: 0,
      queued: 0,
      workers: 0,
    };

  const out: TickSummary = { ...res, workers: 0 };
  if (opts.drain) {
    try {
      out.drain = await opts.drain.drain({ limit: 100, now: deps.now() });
    } catch (e) {
      out.drain = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  out.workers = workersFor(res.queued);
  if (out.workers > 0 && opts.spawn) await opts.spawn(out.workers);
  return out;
}
