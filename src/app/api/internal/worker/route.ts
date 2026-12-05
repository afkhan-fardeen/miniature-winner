import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { createRuntimeDeps, newWorkerId, runWorker } from '@/lib/engine';

// Vercel Hobby limit. The worker stops claiming at WORKER_STOP_CLAIMING_S (25 s) so every job finishes inside 60 s.
export const maxDuration = 60;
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
    // Stops claiming at 25 s of the 60 s Hobby budget; every job is capped at 30 s.
    const summary = await runWorker(createRuntimeDeps(), { workerId: newWorkerId() });
    return NextResponse.json({ ok: true, ...summary });
  } catch {
    return NextResponse.json({ ok: false, error: 'worker_failed' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
