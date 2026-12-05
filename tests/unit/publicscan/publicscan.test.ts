import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryLimiter } from '@/lib/fetcher';
import {
  parseScanTarget,
  createPublicScanService,
  hashIp,
  PUBLIC_SCAN_LIMITS,
} from '@/lib/publicscan';
import { createPgRateLimitStore, withFallback } from '@/lib/ratelimit';
import { createDb } from '../../db/harness';
import { FakeStore, sitemapIndexXml, sitemapXml } from '../../fixtures/fakestore';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const HOST = 'shop-x.example.com';
const fast = () => ({ ...store.fetchCtx, limiter: createMemoryLimiter({ spacingMs: 0 }) });
const resetQuota = () =>
  pg.exec('delete from public.rate_limit_events; delete from public.public_scans');
let pg: PGlite;
let store: FakeStore;
beforeEach(async () => {
  pg = await createDb();
  store = new FakeStore(HOST);
  const shopify = '<link rel="stylesheet" href="https://cdn.shopify.com/s/x.css">';
  store.page('/', { extraHead: shopify });
  store.set('/sitemap.xml', {
    status: 200,
    headers: { 'content-type': 'application/xml' },
    body: sitemapIndexXml(['/sitemap_products_1.xml', '/sitemap_collections_1.xml'], HOST),
  });
  const products = Array.from({ length: 80 }, (_, i) => `/products/p${i}`);
  store.set('/sitemap_products_1.xml', {
    status: 200,
    headers: { 'content-type': 'application/xml' },
    body: sitemapXml(products, HOST),
  });
  store.set('/sitemap_collections_1.xml', {
    status: 200,
    headers: { 'content-type': 'application/xml' },
    body: sitemapXml(['/collections/all'], HOST),
  });
  for (const p of products) store.page(p);
  store.page('/collections/all');
}, 60_000);
afterEach(async () => pg.close());

const db = () => ({
  query: async (t: string, v?: unknown[]) => ({
    rows: (await pg.query(t, v as unknown[])).rows as never[],
  }),
});
const mk = (over: Partial<Parameters<typeof createPublicScanService>[0]> = {}) =>
  createPublicScanService({
    db: db(),
    limiter: createPgRateLimitStore(db()),
    scan: { fetchCtx: fast() },
    salt: 'test-salt',
    ...over,
  });

describe('public one-off scan (D3, T16)', () => {
  it('SEC-25 scans at most 50 URLs, reports findings, stores the result for 24 h and nothing else', async () => {
    store.status('/products/p3', 404);
    store.page('/products/p4', { robots: 'noindex' });
    const r = await mk().start({ domain: HOST, ip: '203.0.113.9' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.urlsChecked).toBeLessThanOrEqual(50);
    expect(r.result.discovery).toBe('sitemap');
    expect(r.result.urlsDiscovered).toBeGreaterThan(50);
    const codes = r.result.findings.map((f) => `${f.code}:${f.path}`);
    expect(codes).toContain('URL.404:/products/p3');
    expect(codes).toContain('SEO.NOINDEX:/products/p4');
    expect(r.result.findings[0]!.severity).toBe('critical');
    const rows = await pg.query<{ hrs: number; ip_hash: string; domain: string }>(
      `select extract(epoch from (expires_at - created_at))/3600 as hrs, ip_hash, domain from public.public_scans`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(Number(rows.rows[0]!.hrs)).toBeLessThanOrEqual(24);
    expect(rows.rows[0]!.ip_hash).toBe(hashIp('203.0.113.9', 'test-salt'));
    expect(rows.rows[0]!.ip_hash).not.toContain('203.0.113.9');
    // no recurring monitoring is created
    expect((await pg.query(`select 1 from public.checks`)).rows).toHaveLength(0);
    expect((await pg.query(`select 1 from public.sites`)).rows).toHaveLength(0);
    // readable by id until it expires, then gone
    expect(await mk().get(r.scanId)).not.toBeNull();
    await pg.exec(`update public.public_scans set expires_at = now() - interval '1 second'`);
    expect(await mk().get(r.scanId)).toBeNull();
    expect(await mk().get('not-a-uuid')).toBeNull();
  });

  it('SEC-25 a repeat request inside the cooldown is served from the stored result without new egress', async () => {
    const svc = mk();
    const first = await svc.start({ domain: HOST, ip: '203.0.113.1' });
    expect(first.ok && !first.cached).toBe(true);
    const before = store.log.length;
    const second = await svc.start({ domain: HOST, ip: '203.0.113.2' });
    expect(second).toMatchObject({ ok: true, cached: true });
    expect(store.log.length).toBe(before);
  });

  it('SEC-25 limits: 3 per IP per day, per-domain cooldown, global ceiling, all in the database', async () => {
    const svc = mk();
    // three different domains from one IP: the fourth is refused before any fetch
    for (const h of ['a-shop.example.com', 'b-shop.example.com', 'c-shop.example.com'])
      await svc.start({ domain: h, ip: '198.51.100.7' }); // unreachable hosts still consume quota
    const r = await svc.start({ domain: 'd-shop.example.com', ip: '198.51.100.7' });
    expect(r).toMatchObject({ ok: false, error: 'rate_limited_ip' });
    // another IP hits the per-domain cooldown after a failed (uncached) scan of the same domain
    await svc.start({ domain: 'e-shop.example.com', ip: '198.51.100.8' });
    expect(await svc.start({ domain: 'e-shop.example.com', ip: '198.51.100.9' })).toMatchObject({
      ok: false,
      error: 'rate_limited_domain',
    });
    expect(PUBLIC_SCAN_LIMITS.perIp.max).toBe(3);
    // window survives a "restart": a new service instance still sees the counters
    expect(await mk().start({ domain: 'f-shop.example.com', ip: '198.51.100.7' })).toMatchObject({
      ok: false,
      error: 'rate_limited_ip',
    });
  });

  it('SEC-25 global ceiling answers busy', async () => {
    const limiter = { hit: async (b: string) => b !== 'pscan:global' };
    expect(await mk({ limiter }).start({ domain: HOST, ip: '203.0.113.5' })).toMatchObject({
      ok: false,
      error: 'busy',
    });
  });

  it('SEC-25 rejects malformed, internal, IP and deny-listed targets before any request', async () => {
    const svc = mk();
    for (const bad of [
      'http://169.254.169.254/latest',
      '127.0.0.1',
      'localhost',
      'db.internal',
      'user@evil.com',
      'shop.example.com:8080',
      '[::1]',
      '',
      'a'.repeat(300),
    ])
      expect((await svc.start({ domain: bad, ip: '1.1.1.1' })).ok, bad).toBe(false);
    expect(await svc.start({ domain: 'www.google.com', ip: '1.1.1.1' })).toMatchObject({
      error: 'denied',
    });
    expect(await svc.start({ domain: 'agency.gov.uk', ip: '1.1.1.1' })).toMatchObject({
      error: 'denied',
    });
    expect(await svc.start({ domain: 'myshopify.com', ip: '1.1.1.1' })).toMatchObject({
      error: 'denied',
    });
    expect(parseScanTarget('https://Some-Store.myshopify.com/x')).toEqual({
      ok: true,
      host: 'some-store.myshopify.com',
    });
    expect(parseScanTarget('evil.example.net', { KLYROO_SCAN_DENYLIST: 'example.net' })).toEqual({
      ok: false,
      error: 'denied',
    });
    expect(store.log).toHaveLength(0);
  });

  it('SEC-25 only Shopify storefronts are scanned; blocked and unresolvable hosts are reported, not scanned', async () => {
    store.page('/', { extraHead: '' }); // no Shopify markers
    const svc = mk();
    expect(await svc.start({ domain: HOST, ip: '1.1.1.1' })).toMatchObject({
      ok: false,
      error: 'not_shopify',
    });
    await resetQuota();
    store.status('/', 403, {
      headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
    });
    expect(await mk().start({ domain: HOST, ip: '1.1.1.2' })).toMatchObject({
      ok: false,
      error: 'blocked',
    });
    await resetQuota();
    expect(await mk().start({ domain: 'nonexistent.example.org', ip: '1.1.1.3' })).toMatchObject({
      ok: false,
      error: 'unreachable',
    });
    const done = await pg.query(`select 1 from public.public_scans where status = 'done'`);
    expect(done.rows).toHaveLength(0);
  });

  it('SEC-25 CAPTCHA, when configured, is checked before quota is consumed', async () => {
    const svc = mk({ captcha: { verify: async (t) => t === 'good' } });
    expect(await svc.start({ domain: HOST, ip: '1.1.1.9' })).toMatchObject({
      error: 'captcha_required',
    });
    expect(
      (await pg.query(`select 1 from public.rate_limit_events where bucket like 'pscan:%'`)).rows,
    ).toHaveLength(0);
    expect((await svc.start({ domain: HOST, ip: '1.1.1.9', captchaToken: 'good' })).ok).toBe(true);
  });

  it('SEC-25 the time budget returns a partial result instead of overrunning the function limit', async () => {
    const r = await mk({ scan: { fetchCtx: fast(), budgetMs: 0 } }).start({
      domain: HOST,
      ip: '1.1.1.10',
    });
    expect(r.ok && r.result.partial).toBe(true);
  });

  it('SEC-25 the limiter falls back to memory when the database is unreachable', async () => {
    const dead = withFallback({
      hit: async () => {
        throw new Error('db down');
      },
    });
    expect(await dead.hit('k', 2, 60)).toBe(true);
    expect(await dead.hit('k', 2, 60)).toBe(true);
    expect(await dead.hit('k', 2, 60)).toBe(false);
  });

  it('SEC-25 prune_ephemeral deletes expired scans and old limiter events', async () => {
    await mk().start({ domain: HOST, ip: '1.1.1.11' });
    await pg.exec(`update public.public_scans set expires_at = now() - interval '1 second'`);
    await pg.exec(`update public.rate_limit_events set at = now() - interval '3 days'`);
    const r = await pg.query<{ r: { public_scans: number; rate_limit_events: number } }>(
      `select public.prune_ephemeral() as r`,
    );
    expect(r.rows[0]!.r.public_scans).toBe(1);
    expect(r.rows[0]!.r.rate_limit_events).toBeGreaterThan(0);
  });
});
