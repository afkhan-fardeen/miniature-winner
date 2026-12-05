import {
  DEFAULT_APP_URL,
  DEFAULT_MARKETING_URL,
  DEFAULT_PARENT_URL,
  hostOfUrl,
} from '../../config/brand';

/**
 * Host structure (D9): company host (apex), marketing host and app host, all configured in src/config/brand.ts.
 * The company landing page lives at COMPANY_PREFIX internally; the apex host rewrites `/` to it.
 */
export type HostKind = 'company' | 'marketing' | 'app' | 'dev';

export interface HostConfig {
  appUrl: string;
  marketingUrl: string;
  /** Company landing page host (useklyroo.com). Optional: without it no host is classified `company`. */
  parentUrl?: string;
}

/** Internal path of the company landing page. Also the preview route on `dev` hosts (*.vercel.app, localhost). */
export const COMPANY_PREFIX = '/_company';

export function hostConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): HostConfig {
  return {
    appUrl:
      env.NEXT_PUBLIC_APP_URL ||
      (env.NODE_ENV === 'production' ? DEFAULT_APP_URL : 'http://localhost:3000'),
    marketingUrl: env.NEXT_PUBLIC_MARKETING_URL || DEFAULT_MARKETING_URL,
    parentUrl: env.NEXT_PUBLIC_PARENT_URL || DEFAULT_PARENT_URL,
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
  if (cfg.parentUrl && h === hostOf(cfg.parentUrl)) return 'company';
  if (h === hostOf(cfg.marketingUrl)) return 'marketing';
  if (h === hostOf(cfg.appUrl)) return 'app';
  return 'dev';
}

const MARKETING_PREFIXES = [
  '/pricing',
  '/bot',
  '/docs',
  '/legal',
  '/scan',
  '/security',
  '/how-monitoring-works',
];

export function isMarketingPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    isCompanyPath(pathname) ||
    MARKETING_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

/** The internal company landing route. */
export function isCompanyPath(pathname: string): boolean {
  return pathname === COMPANY_PREFIX || pathname.startsWith(`${COMPANY_PREFIX}/`);
}

export type HostRoute =
  | { action: 'next' }
  | { action: 'rewrite'; path: string }
  | { action: 'redirect'; to: string; status: 307 | 308 };

/**
 * Pure routing decision for the host split (unit-tested). Returns what the proxy should do before the
 * authentication gate. `to` is absolute for cross-host redirects and a path for same-host ones.
 *  - company host: only `/` (rewritten to COMPANY_PREFIX); marketing paths go to the marketing host, the rest to the app host
 *  - marketing host: marketing paths; app paths go to the app host; the company preview path goes to the company host
 *  - app host: `/` goes to /sites; marketing paths go to the marketing host
 *  - dev (localhost, *.vercel.app previews, unknown hosts): everything is served; `/` is the Sentinel marketing site
 *    and COMPANY_PREFIX previews the company page
 */
export function resolveHostRoute(
  kind: HostKind,
  pathname: string,
  search: string,
  cfg: HostConfig,
): HostRoute {
  const parent = (cfg.parentUrl ?? DEFAULT_PARENT_URL).replace(/\/+$/, '');
  const full = `${pathname}${search}`;
  const marketing = isMarketingPath(pathname);
  if (kind === 'company') {
    if (pathname === '/') return { action: 'rewrite', path: COMPANY_PREFIX };
    if (isCompanyPath(pathname)) return { action: 'redirect', to: `${parent}/`, status: 308 };
    return {
      action: 'redirect',
      to: new URL(full, marketing ? cfg.marketingUrl : cfg.appUrl).toString(),
      status: 308,
    };
  }
  if (kind === 'marketing' && !marketing) {
    return { action: 'redirect', to: new URL(full, cfg.appUrl).toString(), status: 308 };
  }
  if ((kind === 'marketing' || kind === 'app') && isCompanyPath(pathname)) {
    return { action: 'redirect', to: `${parent}/`, status: 308 };
  }
  if (kind === 'app' && marketing) {
    return pathname === '/'
      ? { action: 'redirect', to: '/sites', status: 307 }
      : { action: 'redirect', to: new URL(full, cfg.marketingUrl).toString(), status: 308 };
  }
  return { action: 'next' };
}

const PUBLIC_APP_PREFIXES = [
  '/dev',
  '/login',
  '/signup',
  '/forgot-password',
  '/check-email',
  '/verify-email',
  '/auth',
];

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
