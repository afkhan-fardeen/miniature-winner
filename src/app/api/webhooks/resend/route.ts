import { NextResponse } from 'next/server';
import { getEnginePool } from '@/lib/db/client';
import { handleResendWebhook } from '@/lib/notifications/resend-webhook';
import { PgSuppressionStore } from '@/lib/notifications/suppressions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Signature is checked on the raw body before any DB work; the body is never logged. */
export async function POST(request: Request) {
  // Fail closed: without the signing secret or the engine DB there is nothing safe to do.
  if (!process.env.RESEND_WEBHOOK_SECRET || !process.env.DATABASE_URL_ENGINE)
    return NextResponse.json({ ok: false, result: 'not_configured' }, { status: 500 });
  const rawBody = await request.text();
  const db = getEnginePool();
  const res = await handleResendWebhook(
    { db, suppressions: new PgSuppressionStore(db), secret: process.env.RESEND_WEBHOOK_SECRET },
    { rawBody, headers: request.headers },
  );
  return NextResponse.json(res.body, { status: res.status });
}
