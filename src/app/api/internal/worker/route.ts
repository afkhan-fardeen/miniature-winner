import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { createRuntimeDeps, newWorkerId, runWorker } from '@/lib/engine';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  const header = request.headers.get('authorization');
  // Plan: worker uses INTERNAL_WORKER_TOKEN; CRON_SECRET also accepted so the cron can call it directly.
  if (
    !isAuthorizedCron(header, process.env.INTERNAL_WORKER_TOKEN) &&
    !isAuthorizedCron(header, process.env.CRON_SECRET)
  ) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    // Stops claiming at 240 s of the 300 s budget (02-architecture.md); every job is under 30 s.
    const summary = await runWorker(createRuntimeDeps(), { workerId: newWorkerId() });
    return NextResponse.json({ ok: true, ...summary });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'worker_failed' },
      { status: 500 },
    );
  }
}

export const GET = handle;
export const POST = handle;
