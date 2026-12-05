import { NextResponse } from 'next/server';
import { getEnginePool } from '@/lib/db';
import { createPublicScanService, turnstileVerifier } from '@/lib/publicscan';
import { defaultRateLimitStore } from '@/lib/ratelimit';
import { clientIpFrom } from '@/lib/security';

/** Hobby plan ceiling is 60 s; the scan stops itself at 40 s (SCAN_TIME_BUDGET_MS). */
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const STATUS: Record<string, number> = {
  invalid_domain: 400,
  denied: 403,
  captcha_required: 403,
  rate_limited_ip: 429,
  rate_limited_domain: 429,
  busy: 503,
  not_shopify: 422,
  blocked: 422,
  unreachable: 422,
  failed: 500,
};

function service() {
  if (!process.env.DATABASE_URL_ENGINE) return null;
  return createPublicScanService({
    db: getEnginePool(),
    limiter: defaultRateLimitStore(),
    captcha: turnstileVerifier(),
  });
}

const noStore = { 'cache-control': 'no-store' } as const;

/** POST { domain, captchaToken? } runs a one-off scan and returns the result (kept 24 hours). */
export async function POST(request: Request) {
  const svc = service();
  if (!svc)
    return NextResponse.json(
      { ok: false, error: 'unavailable' },
      { status: 503, headers: noStore },
    );
  let body: { domain?: unknown; captchaToken?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'invalid_domain' },
      { status: 400, headers: noStore },
    );
  }
  const r = await svc.start({
    domain: typeof body.domain === 'string' ? body.domain : '',
    ip: clientIpFrom((n) => request.headers.get(n)),
    ...(typeof body.captchaToken === 'string' ? { captchaToken: body.captchaToken } : {}),
  });
  if (!r.ok) {
    const headers: Record<string, string> = { ...noStore };
    if (r.retryAfterSeconds) headers['retry-after'] = String(r.retryAfterSeconds);
    return NextResponse.json(
      { ok: false, error: r.error, retryAfterSeconds: r.retryAfterSeconds },
      { status: STATUS[r.error] ?? 400, headers },
    );
  }
  return NextResponse.json(r, { headers: noStore });
}

/** GET ?id=<uuid> reads a stored result until it expires. The id is unguessable and never listed. */
export async function GET(request: Request) {
  const svc = service();
  if (!svc)
    return NextResponse.json(
      { ok: false, error: 'unavailable' },
      { status: 503, headers: noStore },
    );
  const id = new URL(request.url).searchParams.get('id') ?? '';
  const found = await svc.get(id);
  if (!found)
    return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404, headers: noStore });
  return NextResponse.json({ ok: true, scanId: id, ...found }, { headers: noStore });
}
