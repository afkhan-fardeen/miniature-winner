/**
 * The scan itself: one pass over at most 50 public URLs of a Shopify storefront, through the SSRF-safe fetcher
 * (concurrency 2, 250 ms spacing, hard time budget). Nothing is stored here; page bodies are parsed and dropped.
 */
import { safeFetch, createMemoryLimiter } from '@/lib/fetcher';
import type { FetchContext, FetchOptions, FetchResult } from '@/lib/fetcher';
import { extractSeo } from '@/lib/engine/seo';
import { parseSitemap, sitemapKind } from '@/lib/engine/sitemap';

export const SCAN_MAX_URLS = 50;
export const SCAN_TIME_BUDGET_MS = 40_000;
const SITEMAP_CAP_BYTES = 2 * 1024 * 1024;
const PAGE_CAP_BYTES = 512 * 1024;
const MAX_FINDINGS = 100;

export type FindingSeverity = 'critical' | 'warning' | 'info';
export interface ScanFinding {
  path: string;
  code: string;
  severity: FindingSeverity;
  message: string;
}
export interface PublicScanResult {
  domain: string;
  startedAt: string;
  finishedAt: string;
  discovery: 'sitemap' | 'products_json' | 'homepage_only';
  urlsDiscovered: number;
  urlsChecked: number;
  partial: boolean;
  summary: { critical: number; warning: number; info: number; healthy: number };
  findings: ScanFinding[];
}

export type ScanFetch = (
  url: string,
  ctx: FetchContext,
  opts?: FetchOptions,
) => Promise<FetchResult>;

export interface ScanDeps {
  fetch?: ScanFetch;
  /** Merged into the fetch context (tests inject the fakestore resolver and transport). */
  fetchCtx?: Partial<FetchContext>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  budgetMs?: number;
  maxUrls?: number;
}

const SHOPIFY_MARKERS = [
  /cdn\.shopify\.com/i,
  /Shopify\.theme/,
  /shopify-digital-wallet/i,
  /myshopify\.com/i,
];

export function looksLikeShopify(headers: Record<string, string>, body: string): boolean {
  if (headers['x-shopid'] || headers['x-shopify-stage'] || headers['x-sorting-hat-shopid'])
    return true;
  return SHOPIFY_MARKERS.some((r) => r.test(body));
}

export interface Prober {
  get(url: string, opts?: FetchOptions): Promise<FetchResult>;
  host: string;
}

/** Fetch helper bound to one host with the polite per-host limiter. */
export function makeProber(host: string, deps: ScanDeps): Prober {
  const f = deps.fetch ?? safeFetch;
  const ctx: FetchContext = {
    verifiedHosts: [host],
    limiter: createMemoryLimiter({ concurrency: 2, spacingMs: 250 }),
    ...deps.fetchCtx,
  };
  return { host, get: (url, opts) => f(url, ctx, opts) };
}

export type StorefrontCheck =
  | { ok: true; host: string; headers: Record<string, string> }
  | { ok: false; reason: 'unreachable' | 'blocked' | 'not_shopify' };

/**
 * Homepage fetch that doubles as the Shopify storefront check. A redirect to the www variant (or back) is followed
 * once; any other cross-host redirect is not scanned.
 */
export async function checkStorefront(
  host: string,
  deps: ScanDeps,
): Promise<StorefrontCheck & { body?: string }> {
  const candidates = [host, host.startsWith('www.') ? host.slice(4) : `www.${host}`];
  let current = host;
  for (let i = 0; i < 2; i++) {
    const p = makeProber(current, { ...deps });
    const r = await p.get(`https://${current}/`, {
      maxBodyBytes: PAGE_CAP_BYTES,
      onOverflow: 'truncate',
    });
    if (!r.ok) return { ok: false, reason: 'unreachable' };
    if (r.outcome === 'redirect_external' && r.destination && i === 0) {
      try {
        const dest = new URL(r.destination).hostname.toLowerCase();
        if (candidates.includes(dest)) {
          current = dest;
          continue;
        }
      } catch {
        // fall through
      }
      return { ok: false, reason: 'not_shopify' };
    }
    if (r.outcome === 'blocked' || r.outcome === 'locked') return { ok: false, reason: 'blocked' };
    if (r.status >= 400) return { ok: false, reason: 'unreachable' };
    if (!looksLikeShopify(r.headers, r.body)) return { ok: false, reason: 'not_shopify' };
    return { ok: true, host: current, headers: r.headers, body: r.body };
  }
  return { ok: false, reason: 'unreachable' };
}

const pathOf = (loc: string, host: string): string | null => {
  try {
    const u = new URL(loc);
    return u.hostname.toLowerCase() === host ? `${u.pathname}${u.search}` : null;
  } catch {
    return null;
  }
};

/** Round-robin across kinds so a 50-URL cap still samples products, collections and pages. */
function sample(groups: string[][], max: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < max; i++) {
    let any = false;
    for (const g of groups) {
      const p = g[i];
      if (p === undefined) continue;
      any = true;
      if (!seen.has(p) && out.length < max) {
        seen.add(p);
        out.push(p);
      }
    }
    if (!any) break;
  }
  return out;
}

export async function discoverUrls(
  p: Prober,
  max: number,
): Promise<{ mode: PublicScanResult['discovery']; paths: string[]; discovered: number }> {
  const xml = async (url: string) => {
    const r = await p.get(url, { maxBodyBytes: SITEMAP_CAP_BYTES, totalTimeoutMs: 8000 });
    return r.ok && r.status === 200 && r.outcome === 'ok' ? parseSitemap(r.body) : null;
  };
  const top = await xml(`https://${p.host}/sitemap.xml`);
  if (top?.ok) {
    const groups: string[][] = [];
    if (top.value.type === 'urlset') {
      groups.push(
        top.value.locs.map((l) => pathOf(l, p.host)).filter((x): x is string => x !== null),
      );
    } else {
      const kinds = ['product', 'collection', 'page'] as const;
      for (const k of kinds) {
        const child = top.value.locs.find((l) => sitemapKind(l) === k);
        const parsed = child ? await xml(child) : null;
        groups.push(
          parsed?.ok && parsed.value.type === 'urlset'
            ? parsed.value.locs.map((l) => pathOf(l, p.host)).filter((x): x is string => x !== null)
            : [],
        );
      }
    }
    const discovered = groups.reduce((a, g) => a + g.length, 0);
    if (discovered > 0) return { mode: 'sitemap', paths: sample(groups, max - 1), discovered };
  }
  const r = await p.get(`https://${p.host}/products.json?limit=${max}`, {
    maxBodyBytes: SITEMAP_CAP_BYTES,
  });
  if (r.ok && r.status === 200 && r.outcome === 'ok') {
    try {
      const j = JSON.parse(r.body) as { products?: { handle?: unknown }[] };
      const paths = (j.products ?? [])
        .map((x) => x.handle)
        .filter((h): h is string => typeof h === 'string' && /^[\w-]{1,200}$/.test(h))
        .map((h) => `/products/${h}`);
      if (paths.length)
        return { mode: 'products_json', paths: paths.slice(0, max - 1), discovered: paths.length };
    } catch {
      // not JSON: homepage only
    }
  }
  return { mode: 'homepage_only', paths: [], discovered: 0 };
}

/** Classifies one fetched page into findings (a subset of the recurring engine's checks, no snapshots). */
export function judgePage(path: string, r: FetchResult): ScanFinding[] {
  const f = (code: string, severity: FindingSeverity, message: string): ScanFinding => ({
    path,
    code,
    severity,
    message,
  });
  if (!r.ok) return [f('URL.UNREACHABLE', 'warning', 'The page could not be fetched.')];
  if (r.outcome === 'blocked' || r.outcome === 'locked' || r.outcome === 'inconclusive') return [];
  const out: ScanFinding[] = [];
  const prefix = /^\/(products|collections)\//.test(path);
  if (r.status === 404 || r.status === 410)
    out.push(f('URL.404', prefix ? 'critical' : 'warning', 'The page returns not found.'));
  else if (r.status >= 500)
    out.push(f('URL.5XX', 'critical', `The page returns a server error (${r.status}).`));
  else if (r.status >= 400) out.push(f('URL.4XX', 'warning', `The page returns HTTP ${r.status}.`));
  if (r.hops.length - 1 >= 3)
    out.push(f('RDR.CHAIN', 'warning', `The URL redirects ${r.hops.length - 1} times.`));
  if (r.outcome === 'redirect_external')
    out.push(f('RDR.EXTERNAL', 'info', 'The URL redirects to another site.'));
  if (r.status === 200 && r.outcome === 'ok' && /html/i.test(r.headers['content-type'] ?? 'html')) {
    const seo = extractSeo(r.body, r.headers, r.url);
    if (seo.robots.includes('noindex') || seo.xrobots.includes('noindex'))
      out.push(f('SEO.NOINDEX', 'warning', 'The page is set to noindex.'));
    if (!seo.title) out.push(f('SEO.NO_TITLE', 'warning', 'The page has no title.'));
    if (!seo.description)
      out.push(f('SEO.NO_DESCRIPTION', 'info', 'The page has no meta description.'));
    if (seo.canonical) {
      try {
        if (new URL(seo.canonical).hostname !== new URL(r.url).hostname)
          out.push(
            f('SEO.CANONICAL_OFFSITE', 'warning', 'The canonical URL points to another host.'),
          );
      } catch {
        // ignore malformed canonical
      }
    }
  }
  return out;
}

export async function runPublicScan(host: string, deps: ScanDeps = {}): Promise<PublicScanResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const max = Math.min(deps.maxUrls ?? SCAN_MAX_URLS, SCAN_MAX_URLS);
  const budget = deps.budgetMs ?? SCAN_TIME_BUDGET_MS;
  const p = makeProber(host, deps);
  const { mode, paths, discovered } = await discoverUrls(p, max);
  const targets = ['/', ...paths.filter((x) => x !== '/')].slice(0, max);
  const findings: ScanFinding[] = [];
  let checked = 0;
  let healthy = 0;
  const queue = [...targets];
  const worker = async () => {
    for (;;) {
      if (now() - started > budget) return;
      const path = queue.shift();
      if (path === undefined) return;
      const r = await p.get(`https://${host}${path}`, {
        maxBodyBytes: PAGE_CAP_BYTES,
        onOverflow: 'truncate',
        totalTimeoutMs: 10_000,
      });
      checked++;
      const j = judgePage(path, r);
      if (j.length === 0) healthy++;
      findings.push(...j);
    }
  };
  await Promise.all([worker(), worker()]);
  const rank = { critical: 0, warning: 1, info: 2 } as const;
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const count = (s: FindingSeverity) => findings.filter((x) => x.severity === s).length;
  return {
    domain: host,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date(now()).toISOString(),
    discovery: mode,
    urlsDiscovered: Math.max(discovered, targets.length),
    urlsChecked: checked,
    partial: queue.length > 0,
    summary: {
      critical: count('critical'),
      warning: count('warning'),
      info: count('info'),
      healthy,
    },
    findings: findings
      .slice(0, MAX_FINDINGS)
      .map((x) => ({ ...x, path: x.path.slice(0, 300), message: x.message.slice(0, 200) })),
  };
}
