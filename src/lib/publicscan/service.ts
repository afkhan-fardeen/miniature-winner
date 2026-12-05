/**
 * Unverified one-off public scan (D3, T16): rate limited per IP, per domain and globally, deny-listed,
 * optionally CAPTCHA protected, Shopify-storefront only, 50-URL cap, results kept 24 hours and never monitored.
 * The UI calls this through src/app/api/public-scan/route.ts (POST starts a scan, GET reads one by id).
 */
import { createHash } from 'node:crypto';
import type { Queryable } from '@/lib/db/queryable';
import type { RateLimitStore } from '@/lib/ratelimit';
import { checkStorefront, runPublicScan, type PublicScanResult, type ScanDeps } from './scan';
import { parseScanTarget } from './input';

export type PublicScanError =
  | 'invalid_domain'
  | 'denied'
  | 'captcha_required'
  | 'rate_limited_ip'
  | 'rate_limited_domain'
  | 'busy'
  | 'not_shopify'
  | 'blocked'
  | 'unreachable'
  | 'failed';

export type StartResult =
  | { ok: true; scanId: string; cached: boolean; result: PublicScanResult; expiresAt: string }
  | { ok: false; error: PublicScanError; retryAfterSeconds?: number };

export const PUBLIC_SCAN_LIMITS = {
  /** 05-security.md: 3 scans per IP per day. */
  perIp: { max: 3, windowS: 86_400 },
  /** One fresh scan per domain per 10 minutes, 6 per day (cached result served inside the cooldown). */
  domainCooldown: { max: 1, windowS: 600 },
  domainDaily: { max: 6, windowS: 86_400 },
  /** Whole-service ceiling so a botnet cannot turn the scanner into an egress cannon. */
  global: { max: 300, windowS: 3_600 },
} as const;

export interface CaptchaVerifier {
  verify(token: string | undefined, ip: string): Promise<boolean>;
}

/**
 * Cloudflare Turnstile siteverify. Active only when TURNSTILE_SECRET_KEY is set (fail closed on any error). The UI
 * must render the widget and CSP must allow challenges.cloudflare.com (script-src, frame-src).
 */
export function turnstileVerifier(
  secret: string | undefined = process.env.TURNSTILE_SECRET_KEY,
): CaptchaVerifier | undefined {
  if (!secret) return undefined;
  return {
    async verify(token, ip) {
      if (!token || token.length > 2048) return false;
      try {
        // eslint-disable-next-line no-restricted-syntax -- fixed Cloudflare API endpoint, not a merchant URL
        const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret, response: token, remoteip: ip }),
          signal: AbortSignal.timeout(5000),
        });
        const j = (await res.json()) as { success?: boolean };
        return j.success === true;
      } catch {
        return false;
      }
    },
  };
}

export interface PublicScanService {
  start(input: { domain: string; ip: string; captchaToken?: string }): Promise<StartResult>;
  get(id: string): Promise<{ result: PublicScanResult; expiresAt: string } | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashIp(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}|${ip}`).digest('hex');
}

export function createPublicScanService(deps: {
  db: Queryable;
  limiter: RateLimitStore;
  captcha?: CaptchaVerifier | undefined;
  scan?: ScanDeps;
  salt?: string;
  env?: Record<string, string | undefined>;
}): PublicScanService {
  const salt =
    deps.salt ?? process.env.PUBLIC_SCAN_SALT ?? process.env.CRON_SECRET ?? 'klyroo-scan';
  const hit = (b: string, l: { max: number; windowS: number }) =>
    deps.limiter.hit(b, l.max, l.windowS);
  const L = PUBLIC_SCAN_LIMITS;

  const cached = async (domain: string) => {
    const r = await deps.db.query<{ id: string; result: PublicScanResult; expires_at: Date }>(
      `select id::text as id, result, expires_at from public.public_scans
        where domain = $1 and status = 'done' and expires_at > now() and created_at > now() - make_interval(secs => $2::int)
        order by created_at desc limit 1`,
      [domain, L.domainCooldown.windowS],
    );
    return r.rows[0];
  };

  return {
    async start({ domain, ip, captchaToken }) {
      const t = parseScanTarget(domain, deps.env ?? process.env);
      if (!t.ok) return { ok: false, error: t.error };
      const host = t.host;

      // A recent result for the same domain is served as is: no egress, no quota for the caller.
      const hot = await cached(host);
      if (hot)
        return {
          ok: true,
          scanId: hot.id,
          cached: true,
          result: hot.result,
          expiresAt: new Date(hot.expires_at).toISOString(),
        };

      if (deps.captcha && !(await deps.captcha.verify(captchaToken, ip)))
        return { ok: false, error: 'captcha_required' };
      if (!(await hit(`pscan:ip:${ip}`, L.perIp)))
        return { ok: false, error: 'rate_limited_ip', retryAfterSeconds: L.perIp.windowS };
      if (!(await hit(`pscan:dom:${host}`, L.domainCooldown)))
        return {
          ok: false,
          error: 'rate_limited_domain',
          retryAfterSeconds: L.domainCooldown.windowS,
        };
      if (!(await hit(`pscan:domday:${host}`, L.domainDaily)))
        return {
          ok: false,
          error: 'rate_limited_domain',
          retryAfterSeconds: L.domainDaily.windowS,
        };
      if (!(await hit('pscan:global', L.global)))
        return { ok: false, error: 'busy', retryAfterSeconds: 600 };

      const ipHash = hashIp(ip, salt);
      const ins = await deps.db.query<{ id: string }>(
        `insert into public.public_scans (domain, ip_hash, status) values ($1, $2, 'running') returning id::text as id`,
        [host, ipHash],
      );
      const id = ins.rows[0]!.id;
      const fail = async (error: PublicScanError): Promise<StartResult> => {
        await deps.db.query(
          `update public.public_scans set status = $2, finished_at = now(), result = $3::jsonb where id = $1::uuid`,
          [id, error === 'failed' ? 'failed' : 'blocked', JSON.stringify({ error })],
        );
        return { ok: false, error };
      };
      try {
        const store = await checkStorefront(host, deps.scan ?? {});
        if (!store.ok) return await fail(store.reason);
        const result = await runPublicScan(store.host, deps.scan ?? {});
        const upd = await deps.db.query<{ expires_at: Date }>(
          `update public.public_scans set status = 'done', finished_at = now(), result = $2::jsonb where id = $1::uuid returning expires_at`,
          [id, JSON.stringify(result)],
        );
        return {
          ok: true,
          scanId: id,
          cached: false,
          result,
          expiresAt: new Date(upd.rows[0]!.expires_at).toISOString(),
        };
      } catch {
        return await fail('failed');
      }
    },

    async get(id) {
      if (!UUID.test(id)) return null;
      const r = await deps.db.query<{ result: PublicScanResult; expires_at: Date; status: string }>(
        `select result, expires_at, status from public.public_scans where id = $1::uuid and expires_at > now()`,
        [id],
      );
      const row = r.rows[0];
      if (!row || row.status !== 'done') return null;
      return { result: row.result, expiresAt: new Date(row.expires_at).toISOString() };
    },
  };
}
