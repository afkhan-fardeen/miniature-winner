/** Host structure (D9): watch.useklyroo.com is marketing, app.watch.useklyroo.com is the app. */
export type HostKind = 'marketing' | 'app' | 'dev';

export interface HostConfig {
  appUrl: string;
  marketingUrl: string;
}

export function hostConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): HostConfig {
  return {
    appUrl: env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
    marketingUrl: env.NEXT_PUBLIC_MARKETING_URL || 'https://watch.useklyroo.com',
  };
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
};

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

const PUBLIC_APP_PREFIXES = ['/dev', '/login', '/signup', '/forgot-password', '/auth'];

export function isPublicAppPath(pathname: string): boolean {
  return PUBLIC_APP_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Routes with their own authentication (cron secret, webhook signature). The session gate skips them. */
export function isSelfAuthenticatedPath(pathname: string): boolean {
  return pathname.startsWith('/api/internal/') || pathname.startsWith('/api/webhooks/');
}
