import { NextResponse } from 'next/server';
import { getBillingPool, getEnginePool } from '@/lib/db/client';
import { enqueueAlert } from '@/lib/db/engine';
import { handlePolarWebhook } from '@/lib/billing/webhook';
import { listExcessSites } from '@/lib/billing/limits';
import { productMapFromEnv } from '@/lib/billing/plans';
import { pgTransaction } from '@/lib/billing/tx';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Canonical URL, no redirects (Polar counts a redirect as failed). Signature is verified before any DB work. */
export async function POST(request: Request) {
  const secret = process.env.POLAR_WEBHOOK_SECRET;
  if (!secret || !process.env.DATABASE_URL_BILLING || !process.env.DATABASE_URL_ENGINE)
    return NextResponse.json({ ok: false, result: 'not_configured' }, { status: 500 });
  const rawBody = await request.text();
  const res = await handlePolarWebhook(
    {
      secrets: [secret],
      withTransaction: pgTransaction(getBillingPool()),
      products: productMapFromEnv(),
      // Billing role cannot write alerts_outbox; owner mail goes through the engine role (see notes).
      notify: async (n) => {
        const engine = getEnginePool();
        const excess = n.reason === 'downgraded' ? await listExcessSites(engine, n.orgId) : [];
        await enqueueAlert(engine, {
          orgId: n.orgId,
          channel: 'email',
          kind: 'system',
          dedupeKey: n.dedupeKey,
          payload: {
            template: n.template,
            vars: { plan: n.plan, reason: n.reason, excess_sites: excess.map((x) => x.domain) },
          },
        });
      },
    },
    { rawBody, headers: request.headers },
  );
  return NextResponse.json(res.body, { status: res.status });
}
