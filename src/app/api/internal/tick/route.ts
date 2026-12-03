import { after, NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { createRuntimeDeps, loadOutboxDrain, postWorkers, runTick } from '@/lib/engine';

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
      drain: await loadOutboxDrain(deps),
      // after() lets the cron response return immediately while the fan-out requests are issued.
      spawn: (n) => after(() => postWorkers(origin, token, n)),
    });
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'tick_failed' },
      { status: 500 },
    );
  }
}

export const GET = handle;
export const POST = handle;
