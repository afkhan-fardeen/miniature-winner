import { DEFAULT_APP_URL, DEFAULT_MARKETING_URL, hostOfUrl } from '../../config/brand';

/** Host structure (D9): one marketing host and one app host, both configured in src/config/brand.ts. */
export type HostKind = 'marketing' | 'app' | 'dev';

export interface HostConfig {
  appUrl: string;
  marketingUrl: string;
}

export function hostConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): HostConfig {
  return {
    appUrl:
      env.NEXT_PUBLIC_APP_URL ||
      (env.NODE_ENV === 'production' ? DEFAULT_APP_URL : 'http://localhost:3000'),
    marketingUrl: env.NEXT_PUBLIC_MARKETING_URL || DEFAULT_MARKETING_URL,
  };
}

const hostOf = hostOfUrl;

const isLocal = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);

/**
 * `dev` (localhost or an unknown preview host) serves every route, with marketing at `/`.
 * Marketing and app hosts are strict so app routes never answer on the marketing host.
 */
export function hostKind(host: string | null, cfg: HostConfig): HostKind {
  const h = (host ?? '').toLowerCase();
  if (!h || isLocal(h)) return 'dev';
  if (h === hostOf(cfg.marketingUrl)) return 'marketing';
  if (h === hostOf(cfg.appUrl)) return 'app';
  return 'dev';
}

const MARKETING_PREFIXES = ['/pricing', '/bot', '/docs', '/legal'];

export function isMarketingPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    MARKETING_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

const PUBLIC_APP_PREFIXES = ['/dev', '/login', '/signup', '/forgot-password', '/auth', '/scan'];

export function isPublicAppPath(pathname: string): boolean {
  return PUBLIC_APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Routes with their own authentication (cron secret, webhook signature). The session gate skips them. */
export function isSelfAuthenticatedPath(pathname: string): boolean {
  return (
    pathname.startsWith('/api/internal/') ||
    pathname.startsWith('/api/webhooks/') ||
    // public one-off scan: protected by rate limits, deny-list and optional CAPTCHA, not by a session
    pathname === '/api/public-scan'
  );
}
