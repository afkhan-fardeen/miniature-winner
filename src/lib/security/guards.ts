import { brand } from '@/config/brand';
import { createSlidingWindowLimiter } from '@/lib/auth/throttle';
import { isDenyListedHost, normaliseHostname } from './url';

/** Verification checks fire real DNS and HTTP requests at a not-yet-proven host: 12 per site per hour (05-security.md). */
const verifyLimiter = createSlidingWindowLimiter(12, 3_600_000);
export function allowVerificationCheck(siteId: string, now?: number): boolean {
  return verifyLimiter.hit(`verify:${siteId}`, now);
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Hosts a tenant may never register as a site: our own hosts, the Supabase project host, and the operator
 * abuse deny-list (KLYROO_HOST_DENYLIST, comma separated). Suffix match, so subdomains are covered.
 */
export function siteHostDenyList(env: Record<string, string | undefined> = process.env): string[] {
  const own = [
    hostOf(env.NEXT_PUBLIC_APP_URL),
    hostOf(env.NEXT_PUBLIC_MARKETING_URL),
    hostOf(env.NEXT_PUBLIC_SUPABASE_URL),
    hostOf(brand.parentUrl),
    'supabase.co',
    'polar.sh',
    'resend.com',
    'vercel.app',
  ];
  const extra = (env.KLYROO_HOST_DENYLIST ?? '').split(',');
  return [...own, ...extra]
    .filter((h): h is string => Boolean(h && h.trim()))
    .map((h) => normaliseHostname(h.trim()));
}

export function isSiteHostForbidden(
  host: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return isDenyListedHost(host, siteHostDenyList(env));
}
