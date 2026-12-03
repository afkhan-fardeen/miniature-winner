/**
 * In-process fake Shopify storefront for offline tests (09-testing.md "fakestore").
 * It plugs in at the fetcher's Transport and DNS seams, so every test still goes through safeFetch
 * (SSRF guard, redirects, body caps) without opening a socket. It records each request with the number of
 * requests in flight, so politeness (SCH-04) and body budgets (IMG-07) can be asserted from the log.
 */
import { gzipSync } from 'node:zlib';
import type { DnsResolver, FetchContext, Transport, TransportResponse } from '@/lib/fetcher/types';

export interface FakeResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** Cut the body after this many bytes (truncated XML). */
  truncateAt?: number;
  /** Simulate a connect/read timeout. */
  hang?: boolean;
  /** Simulate a network failure. */
  error?: 'ECONNREFUSED' | 'ENOTFOUND';
  delayMs?: number;
}
export type FakeHandler =
  | FakeResponse
  | ((req: { method: string; path: string; headers: Record<string, string> }) => FakeResponse);
/** A response, or a sequence consumed one request at a time (last entry repeats). */
export type FakeRoute = FakeHandler | FakeHandler[];

export interface LoggedRequest {
  at: number;
  method: string;
  host: string;
  path: string;
  headers: Record<string, string>;
  inflight: number;
  bytesServed: number;
}

export interface ProductSpec {
  title?: string;
  description?: string | null;
  canonical?: string | null;
  robots?: string;
  xRobots?: string;
  extraHead?: string;
  status?: number;
}

export function pageHtml(p: ProductSpec = {}): string {
  const title = p.title ?? 'Black Leggings';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
${p.description === null ? '' : `<meta name="description" content="${p.description ?? 'Soft leggings'}">`}
${p.canonical === null ? '' : `<link rel="canonical" href="${p.canonical ?? '/products/black-leggings'}">`}
${p.robots ? `<meta name="robots" content="${p.robots}">` : ''}${p.extraHead ?? ''}
</head><body><footer>${Math.random()} csrf-${Math.random()}</footer></body></html>`;
}

export const sitemapXml = (urls: string[], host: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls
    .map((u) => `<url><loc>https://${host}${u}</loc></url>`)
    .join('')}</urlset>`;

export const sitemapIndexXml = (children: string[], host: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${children
    .map((c) => `<sitemap><loc>https://${host}${c}</loc></sitemap>`)
    .join('')}</sitemapindex>`;

export const IMAGE_BYTES = new Uint8Array(2048).fill(7);

export class FakeStore {
  readonly log: LoggedRequest[] = [];
  readonly routes = new Map<string, FakeRoute>();
  private counters = new Map<string, number>();
  private inflight = 0;
  /** `site-down`: every path answers 503. `challenge`: every page answers a 200 bot wall. */
  mode: 'normal' | 'site-down' | 'challenge' = 'normal';
  /** Hosts that resolve (to a public documentation address); everything else fails DNS. */
  readonly hosts = new Set<string>();

  constructor(readonly host = 'shop-a.example.com') {
    this.hosts.add(host);
    this.hosts.add(`www.${host}`);
    this.hosts.add('cdn.shopify.com');
  }

  set(path: string, route: FakeRoute): this {
    this.routes.set(path, route);
    this.counters.delete(path);
    return this;
  }
  setMethod(method: string, path: string, route: FakeRoute): this {
    return this.set(`${method} ${path}`, route);
  }
  page(path: string, spec: ProductSpec = {}): this {
    return this.set(path, {
      status: spec.status ?? 200,
      headers: {
        'content-type': 'text/html',
        ...(spec.xRobots ? { 'x-robots-tag': spec.xRobots } : {}),
      },
      body: pageHtml(spec),
    });
  }
  status(path: string, status: number, extra: Partial<FakeResponse> = {}): this {
    return this.set(path, {
      status,
      headers: { 'content-type': 'text/html' },
      body: status >= 400 ? '<html><head><title>Error</title></head></html>' : '',
      ...extra,
    });
  }
  redirect(from: string, to: string, status = 301): this {
    return this.set(from, { status, headers: { location: to } });
  }
  image(path: string, extra: Partial<FakeResponse> = {}): this {
    return this.set(path, {
      status: 200,
      headers: { 'content-type': 'image/jpeg', 'content-length': String(IMAGE_BYTES.length) },
      body: IMAGE_BYTES,
      ...extra,
    });
  }
  sitemap(urls: string[], path = '/sitemap_products_1.xml'): this {
    return this.set(path, {
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: sitemapXml(urls, this.host),
    });
  }
  sitemapIndex(children: string[]): this {
    return this.set('/sitemap.xml', {
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: sitemapIndexXml(children, this.host),
    });
  }
  productsJson(
    products: { handle: string; images?: { src: string; position?: number }[] }[],
  ): this {
    return this.set('/products.json', {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        products: products.map((p) => ({ handle: p.handle, images: p.images ?? [] })),
      }),
    });
  }

  requests(filter?: { method?: string; path?: string | RegExp }): LoggedRequest[] {
    return this.log.filter(
      (r) =>
        (!filter?.method || r.method === filter.method) &&
        (!filter?.path ||
          (typeof filter.path === 'string' ? r.path === filter.path : filter.path.test(r.path))),
    );
  }
  maxInflight(): number {
    return this.log.reduce((m, r) => Math.max(m, r.inflight), 0);
  }
  /** Smallest gap between consecutive request starts on one host, in ms. */
  minSpacingMs(host = this.host): number {
    const t = this.log.filter((r) => r.host === host).map((r) => r.at);
    let min = Infinity;
    for (let i = 1; i < t.length; i++) min = Math.min(min, t[i]! - t[i - 1]!);
    return min;
  }

  private resolveRoute(
    method: string,
    path: string,
    headers: Record<string, string>,
  ): FakeResponse | undefined {
    const route =
      this.routes.get(`${method} ${path}`) ??
      this.routes.get(path) ??
      this.routes.get(path.split('?')[0]!);
    if (route === undefined) return undefined;
    const key = `${method} ${path}`;
    const n = this.counters.get(key) ?? 0;
    this.counters.set(key, n + 1);
    const entry = Array.isArray(route) ? route[Math.min(n, route.length - 1)]! : route;
    return typeof entry === 'function' ? entry({ method, path, headers }) : entry;
  }

  readonly transport: Transport = async (req) => {
    const path = req.url.pathname + req.url.search;
    const headers = Object.fromEntries(
      Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v]),
    );
    this.inflight++;
    const entry: LoggedRequest = {
      at: Date.now(),
      method: req.method,
      host: req.url.hostname,
      path,
      headers,
      inflight: this.inflight,
      bytesServed: 0,
    };
    this.log.push(entry);
    const release = () => {
      if (this.inflight > 0) this.inflight--;
    };
    let r: FakeResponse | undefined;
    if (this.mode === 'site-down') r = { status: 503, body: 'down' };
    else if (this.mode === 'challenge' && !path.startsWith('/sitemap') && !/\.(jpg|png)/.test(path))
      r = {
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><title>Just a moment...</title><script src="/cdn-cgi/challenge-platform/x"></script></html>',
      };
    else r = this.resolveRoute(req.method, path, headers);
    if (!r)
      r = {
        status: 404,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>404 Not Found</title></head></html>',
      };
    if (r.delayMs) await new Promise((res) => setTimeout(res, r.delayMs));
    if (r.error) {
      release();
      throw Object.assign(new Error(r.error), { code: r.error });
    }
    if (r.hang) {
      await new Promise((_, rej) =>
        req.signal.addEventListener('abort', () =>
          rej(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        ),
      );
    }
    let bytes =
      typeof r.body === 'string' ? new TextEncoder().encode(r.body) : (r.body ?? new Uint8Array());
    if (r.truncateAt !== undefined) bytes = bytes.subarray(0, r.truncateAt);
    // honour Range for the ranged-GET image fallback (IMG-03, IMG-07)
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers['range'] ?? '');
    let status = r.status ?? 200;
    const rh = { ...(r.headers ?? {}) };
    if (range && status === 200 && req.method === 'GET') {
      bytes = bytes.subarray(Number(range[1]), Number(range[2]) + 1);
      status = 206;
      rh['content-range'] =
        `bytes ${range[1]}-${range[2]}/${typeof r.body === 'string' ? r.body.length : (r.body?.length ?? 0)}`;
    }
    const body = req.method === 'HEAD' ? new Uint8Array() : bytes;
    entry.bytesServed = body.length;
    const res: TransportResponse = {
      status,
      headers: rh,
      body: (async function* () {
        if (body.length) yield body;
      })(),
      close: release,
    };
    return res;
  };

  readonly resolver: DnsResolver = async (host) =>
    this.hosts.has(host.toLowerCase()) ? [{ address: '93.184.216.34', family: 4 }] : [];

  /** Spread into EngineDeps.fetchCtx. */
  get fetchCtx(): Partial<FetchContext> {
    return { transport: this.transport, resolver: this.resolver };
  }
}

export const gz = (s: string) => new Uint8Array(gzipSync(Buffer.from(s)));
