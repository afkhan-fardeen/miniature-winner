import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';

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
  return NextResponse.json({ error: 'not_implemented' }, { status: 501 });
}

export const GET = handle;
export const POST = handle;
