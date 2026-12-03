import { NextResponse } from 'next/server';
import { isAuthorizedCron } from '@/lib/auth/cron';

export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  if (!isAuthorizedCron(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  return NextResponse.json({ error: 'not_implemented' }, { status: 501 });
}

export const GET = handle;
export const POST = handle;
