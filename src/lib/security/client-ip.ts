import { isIP } from 'node:net';

/**
 * Client address for rate limiting. On Vercel the platform sets `x-vercel-forwarded-for` and `x-real-ip` itself, so
 * they are preferred over the client-appendable `x-forwarded-for`. Anything that is not an IP literal is ignored.
 */
export function clientIpFrom(get: (name: string) => string | null | undefined): string {
  const candidates = [
    get('x-vercel-forwarded-for'),
    get('x-real-ip'),
    (get('x-forwarded-for') ?? '').split(',')[0],
  ];
  for (const c of candidates) {
    const v = c?.trim();
    if (v && isIP(v) !== 0) return v;
  }
  return 'unknown';
}
