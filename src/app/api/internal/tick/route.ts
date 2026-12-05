import { after, NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { createRuntimeDeps, postWorkers, runTick } from '@/lib/engine';
import { createOutboxDrain } from '@/lib/notifications';
import { enforceSiteLimits } from '@/lib/billing';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  // Vercel Cron sends `Authorization: Bearer $CRON_SECRET` (verify against the current Vercel cron docs).
  if (!isAuthorizedCron(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const deps = createRuntimeDeps();
  const token = process.env.INTERNAL_WORKER_TOKEN ?? process.env.CRON_SECRET ?? '';
  const origin = new URL(request.url).origin;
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
    return NextResponse.json({ ok: true, ...summary, billing });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'tick_failed' },
      { status: 500 },
    );
  }
}

export const GET = handle;
export const POST = handle;
