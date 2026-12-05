/** Input validation and abuse deny-list for the unverified one-off public scan (D3, T16). */
import { isDenyListedHost, isSiteHostForbidden, normaliseSiteHost } from '@/lib/security';

/**
 * Hosts that are never scanned: very large non-Shopify properties that only attract abuse, plus government and
 * military suffixes. Our own hosts and infrastructure come from `isSiteHostForbidden`. Operators extend this with
 * KLYROO_SCAN_DENYLIST (comma separated, suffix match).
 */
export const BUILTIN_SCAN_DENYLIST = [
  'google.com',
  'youtube.com',
  'facebook.com',
  'instagram.com',
  'amazon.com',
  'apple.com',
  'microsoft.com',
  'cloudflare.com',
  'github.com',
  'shopify.com',
  'myshopify.com', // bare platform host; a store lives on <name>.myshopify.com
  'gov',
  'gov.uk',
  'mil',
  'edu',
];

export type ScanInputError = 'invalid_domain' | 'denied';

export function parseScanTarget(
  input: string,
  env: Record<string, string | undefined> = process.env,
): { ok: true; host: string } | { ok: false; error: ScanInputError } {
  if (typeof input !== 'string' || input.length === 0 || input.length > 253) {
    return { ok: false, error: 'invalid_domain' };
  }
  const n = normaliseSiteHost(input);
  if (!n.ok) return { ok: false, error: 'invalid_domain' };
  const extra = (env.KLYROO_SCAN_DENYLIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // Exact bare-platform host is denied; <store>.myshopify.com is allowed.
  if (n.host === 'myshopify.com') return { ok: false, error: 'denied' };
  const list = [...BUILTIN_SCAN_DENYLIST.filter((h) => h !== 'myshopify.com'), ...extra];
  if (isDenyListedHost(n.host, list) || isSiteHostForbidden(n.host, env)) {
    return { ok: false, error: 'denied' };
  }
  return { ok: true, host: n.host };
}
