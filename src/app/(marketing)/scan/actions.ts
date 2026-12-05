'use server';

import { headers } from 'next/headers';
import { isFixtureMode } from '@/lib/auth/mode';
import { getEnginePool } from '@/lib/db';
import {
  createPublicScanService,
  turnstileVerifier,
  type PublicScanResult,
} from '@/lib/publicscan';
import { defaultRateLimitStore } from '@/lib/ratelimit';
import { clientIpFrom, normaliseSiteHost } from '@/lib/security';

/** Everything the page can show when a scan does not produce a result. */
export type ScanFailure =
  | 'invalid_domain'
  | 'denied'
  | 'captcha_required'
  | 'rate_limited_ip'
  | 'rate_limited_domain'
  | 'busy'
  | 'not_shopify'
  | 'blocked'
  | 'unreachable'
  | 'failed'
  | 'unavailable'
  | 'not_found';

export type ScanOutcome =
  | { ok: true; scanId: string; cached: boolean; result: PublicScanResult; expiresAt: string }
  | { ok: false; error: ScanFailure; retryAfterSeconds?: number };

function service() {
  if (!process.env.DATABASE_URL_ENGINE) return null;
  return createPublicScanService({
    db: getEnginePool(),
    limiter: defaultRateLimitStore(),
    captcha: turnstileVerifier(),
  });
}

/** Deterministic fixture scans so the flow can be built, screenshotted and tested with no backend. */
function fixtureScan(host: string): ScanOutcome {
  if (host.includes('limit'))
    return { ok: false, error: 'rate_limited_ip', retryAfterSeconds: 5400 };
  if (host.includes('blocked')) return { ok: false, error: 'blocked' };
  if (host.includes('notshopify')) return { ok: false, error: 'not_shopify' };
  if (host.includes('down')) return { ok: false, error: 'unreachable' };
  const now = Date.now();
  const clean = host.includes('clean');
  return {
    ok: true,
    scanId: '00000000-0000-4000-8000-000000000001',
    cached: false,
    expiresAt: new Date(now + 24 * 3600_000).toISOString(),
    result: {
      domain: host,
      startedAt: new Date(now - 18_000).toISOString(),
      finishedAt: new Date(now).toISOString(),
      discovery: 'sitemap',
      urlsDiscovered: 412,
      urlsChecked: 50,
      partial: host.includes('partial'),
      summary: clean
        ? { critical: 0, warning: 0, info: 1, healthy: 49 }
        : { critical: 2, warning: 3, info: 2, healthy: 43 },
      findings: clean
        ? [
            {
              path: '/',
              code: 'SEO_DESC_SHORT',
              severity: 'info',
              message: 'Meta description is short (48 characters).',
            },
          ]
        : [
            {
              path: '/products/black-leggings',
              code: 'URL_404',
              severity: 'critical',
              message: 'Page returns 404.',
            },
            {
              path: '/collections/sale',
              code: 'RDR_LOOP',
              severity: 'critical',
              message: 'Redirect loop: /collections/sale redirects to itself.',
            },
            {
              path: '/products/linen-shirt',
              code: 'SEO_TITLE_MISSING',
              severity: 'warning',
              message: 'Page has no title tag.',
            },
            {
              path: '/pages/about',
              code: 'SEO_DESC_MISSING',
              severity: 'warning',
              message: 'Page has no meta description.',
            },
            {
              path: '/products/sample-3',
              code: 'IMG_MISSING',
              severity: 'warning',
              message: 'Product has no image.',
            },
            {
              path: '/',
              code: 'SEO_CANONICAL',
              severity: 'info',
              message: 'Canonical URL points to a different host.',
            },
            {
              path: '/pages/shipping',
              code: 'SEO_DESC_SHORT',
              severity: 'info',
              message: 'Meta description is short (41 characters).',
            },
          ],
    },
  };
}

export async function runPublicScanAction(
  domain: string,
  captchaToken?: string,
): Promise<ScanOutcome> {
  if (isFixtureMode()) {
    const n = normaliseSiteHost(domain);
    return n.ok ? fixtureScan(n.host) : { ok: false, error: 'invalid_domain' };
  }
  const svc = service();
  if (!svc) return { ok: false, error: 'unavailable' };
  const h = await headers();
  const r = await svc.start({
    domain: typeof domain === 'string' ? domain : '',
    ip: clientIpFrom((n) => h.get(n)),
    ...(captchaToken ? { captchaToken } : {}),
  });
  return r.ok
    ? r
    : {
        ok: false,
        error: r.error,
        ...(r.retryAfterSeconds ? { retryAfterSeconds: r.retryAfterSeconds } : {}),
      };
}

export async function readPublicScanAction(id: string): Promise<ScanOutcome> {
  if (isFixtureMode()) return fixtureScan('demo-store.example');
  const svc = service();
  if (!svc) return { ok: false, error: 'unavailable' };
  const found = await svc.get(id);
  return found
    ? { ok: true, scanId: id, cached: true, result: found.result, expiresAt: found.expiresAt }
    : { ok: false, error: 'not_found' };
}
