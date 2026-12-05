import { after, NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { getBillingPool } from '@/lib/db';
import { createRuntimeDeps, postWorkers, runMaintenance, runTick } from '@/lib/engine';
import { createOutboxDrain } from '@/lib/notifications';
import {
  enforceSiteLimits,
  HttpPolarReader,
  pgTransaction,
  productMapFromEnv,
  reconcilePolar,
} from '@/lib/billing';

// Vercel Hobby caps functions at 60 s. cron-job.org calls this every minute; the advisory lock makes overlap harmless.
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** Nightly Polar reconciliation as the billing role. Absent (null) unless Polar and the billing database are configured. */
function reconcileJob() {
  const accessToken = process.env.POLAR_ACCESS_TOKEN;
  if (!accessToken || !process.env.DATABASE_URL_BILLING) return undefined;
  const pool = getBillingPool();
  return () =>
    reconcilePolar({
      db: pool,
      polar: new HttpPolarReader({
        accessToken,
        sandbox: process.env.POLAR_SERVER === 'sandbox' || process.env.NODE_ENV !== 'production',
      }),
      products: productMapFromEnv(),
      withTransaction: pgTransaction(pool),
    });
}

async function handle(request: Request) {
  // cron-job.org (or Vercel Cron) sends `Authorization: Bearer $CRON_SECRET`.
  if (!isAuthorizedCron(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const started = Date.now();
  const deps = createRuntimeDeps();
  const token = process.env.INTERNAL_WORKER_TOKEN ?? process.env.CRON_SECRET ?? '';
  // Never derive the self-call target (which carries the worker token) from request headers.
  const origin = process.env.NEXT_PUBLIC_APP_URL
    ? new URL(process.env.NEXT_PUBLIC_APP_URL).origin
    : new URL(request.url).origin;
  try {
    const summary = await runTick(deps, {
      drain: createOutboxDrain(deps.db),
      // after() lets the cron response return immediately while the fan-out requests are issued.
      spawn: (n) => after(() => postWorkers(origin, token, n)),
    });
    // Billing housekeeping, best effort so it can never fail the tick: grace -> restricted, pause sites over the cap.
    const billing = await Promise.all([
      deps.db
        .query<{ n: number }>('select public.expire_grace_periods() as n')
        .then((r) => ({ graceExpired: r.rows[0]?.n ?? 0 })),
      enforceSiteLimits(deps.db, deps.now()).then((ids) => ({ sitesPaused: ids.length })),
    ]).then(
      (r) => Object.assign({}, ...r) as { graceExpired: number; sitesPaused: number },
      () => ({ error: 'billing_housekeeping_failed' }),
    );
    // Purge, nightly reconciliation and the dead-man's-switch ping (skipped when another tick held the lock).
    const maintenance = summary.skipped
      ? undefined
      : await runMaintenance({
          db: deps.db,
          reconcile: reconcileJob(),
          heartbeatUrl: process.env.HEARTBEAT_URL,
          elapsedMs: Date.now() - started,
        });
    return NextResponse.json({ ok: true, ...summary, billing, maintenance });
  } catch {
    return NextResponse.json({ ok: false, error: 'tick_failed' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
