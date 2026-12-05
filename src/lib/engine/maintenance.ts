/**
 * Housekeeping that rides on the minute tick: hourly purge of expired public scans and limiter rows, the nightly
 * billing reconciliation (once per day through a last-run marker) and the dead-man's-switch heartbeat ping.
 * Every step is best effort and time boxed so none of them can fail or slow the tick past the 60 s Hobby limit.
 */
import type { Queryable } from '@/lib/db/queryable';

/**
 * True for exactly one caller per interval: claims the marker row in a single statement, so overlapping ticks on
 * several instances cannot both run the job.
 */
export async function claimDue(
  db: Queryable,
  key: string,
  intervalSeconds: number,
): Promise<boolean> {
  const r = await db.query<{ key: string }>(
    `insert into public.system_flags (key, value) values ($1::text, to_jsonb(now()))
     on conflict (key) do update set value = excluded.value, updated_at = now()
       where public.system_flags.updated_at <= now() - make_interval(secs => $2::int)
     returning key`,
    [key, intervalSeconds],
  );
  return r.rows.length === 1;
}

/** After a failed run, make the marker due again in `retryAfterSeconds` instead of waiting a full interval. */
export async function retrySoon(
  db: Queryable,
  key: string,
  intervalSeconds: number,
  retryAfterSeconds: number,
): Promise<void> {
  await db.query(
    `update public.system_flags set updated_at = now() - make_interval(secs => $2::int) where key = $1::text`,
    [key, Math.max(0, intervalSeconds - retryAfterSeconds)],
  );
}

/** GET the operator's heartbeat URL (Better Stack, Healthchecks and similar). https only, 3 s, never throws. */
export async function pingHeartbeat(
  url: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- operator-configured monitoring endpoint, not a merchant URL
    const res = await fetchImpl(u, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface MaintenanceSummary {
  pruned?: Record<string, number> | { error: string };
  reconcile?: unknown;
  heartbeat?: boolean;
}

export const PRUNE_INTERVAL_S = 3600;
export const RECONCILE_INTERVAL_S = 23 * 3600;
export const RECONCILE_RETRY_S = 3600;

export async function runMaintenance(deps: {
  db: Queryable;
  /** Returns a summary with `ok`; absent when Polar or the billing database is not configured. */
  reconcile?: () => Promise<{ ok: boolean }>;
  heartbeatUrl?: string | undefined;
  fetchImpl?: typeof fetch;
  /** Skip the optional jobs when the tick has already used this much of its budget. */
  elapsedMs: number;
  budgetMs?: number;
}): Promise<MaintenanceSummary> {
  const out: MaintenanceSummary = {};
  const roomy = deps.elapsedMs < (deps.budgetMs ?? 30_000);
  if (roomy) {
    try {
      if (await claimDue(deps.db, 'maintenance.prune', PRUNE_INTERVAL_S)) {
        const r = await deps.db.query<{ r: Record<string, number> }>(
          'select public.prune_ephemeral() as r',
        );
        out.pruned = r.rows[0]?.r ?? {};
      }
    } catch {
      out.pruned = { error: 'prune_failed' };
    }
    if (deps.reconcile) {
      try {
        if (await claimDue(deps.db, 'billing.reconcile', RECONCILE_INTERVAL_S)) {
          const r = await deps.reconcile();
          out.reconcile = r;
          await deps.db.query(
            `update public.system_flags set value = $1::jsonb where key = 'billing.reconcile'`,
            [JSON.stringify({ at: new Date().toISOString(), ...r })],
          );
          if (!r.ok)
            await retrySoon(deps.db, 'billing.reconcile', RECONCILE_INTERVAL_S, RECONCILE_RETRY_S);
        }
      } catch {
        out.reconcile = { ok: false, error: 'reconcile_crashed' };
        await retrySoon(
          deps.db,
          'billing.reconcile',
          RECONCILE_INTERVAL_S,
          RECONCILE_RETRY_S,
        ).catch(() => undefined);
      }
    }
  }
  out.heartbeat = await pingHeartbeat(deps.heartbeatUrl, deps.fetchImpl);
  return out;
}
