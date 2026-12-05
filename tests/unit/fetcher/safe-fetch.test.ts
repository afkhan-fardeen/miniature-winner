import { brand } from '@/config/brand';
import { describe, expect, it, vi } from 'vitest';
import corpus from '../../fixtures/ssrf/corpus.json';
import { safeFetch, isTestLoopbackAllowed } from '@/lib/fetcher/safe-fetch';
import { createMemoryLimiter } from '@/lib/fetcher/limiter';
import { USER_AGENT, type FetchContext } from '@/lib/fetcher/types';
import { fakeResolver, fakeTransport } from './helpers';

const PUBLIC = '93.184.216.34';
const ctxFor = (
  hosts: string[],
  routes: Parameters<typeof fakeTransport>[0],
  dns: Record<string, string[] | string[][]> = {},
  extra: Partial<FetchContext> = {},
) => {
  const t = fakeTransport(routes);
  const d = fakeResolver({ 'good.com': [PUBLIC], 'www.good.com': [PUBLIC], ...dns });
  const ctx: FetchContext = {
    verifiedHosts: hosts,
    resolver: d.resolver,
    transport: t.transport,
    ...extra,
  };
  return { ctx, t, d };
};

describe('happy path and request shape', () => {
  it('fetches with fixed UA, headers, pinned IP, no cookies', async () => {
    const { ctx, t } = ctxFor(['good.com'], {
      'https://good.com/': { body: '<html>hi</html>', headers: { 'content-type': 'text/html' } },
    });
    const r = await safeFetch('https://GOOD.com./', ctx, {
      headers: {
        Cookie: 'a=b',
        'User-Agent': 'evil',
        Authorization: 'x',
        Range: 'bytes=0-9',
        'X-Bad': 'a\r\nHost: evil',
      },
    });
    expect(r).toMatchObject({ ok: true, outcome: 'ok', status: 200, body: '<html>hi</html>' });
    const req = t.calls[0]!;
    expect(req.address).toBe(PUBLIC);
    expect(req.headers['User-Agent']).toBe(USER_AGENT);
    expect(USER_AGENT).toBe(brand.userAgent);
    expect(USER_AGENT).toMatch(/^KlyrooSentinel\/1\.0 \(\+https?:\/\/\S+\/bot\)$/);
    expect(req.headers['Accept-Encoding']).toBe('gzip, br');
    expect(req.headers.Range).toBe('bytes=0-9');
    expect(Object.keys(req.headers).map((k) => k.toLowerCase())).not.toContain('cookie');
    expect(Object.keys(req.headers).map((k) => k.toLowerCase())).not.toContain('authorization');
    expect(req.headers['X-Bad']).toBeUndefined();
  });
  it('returns typed failure instead of throwing for garbage', async () => {
    const { ctx } = ctxFor(['good.com'], {});
    expect(await safeFetch('not a url', ctx)).toMatchObject({ ok: false, reason: 'invalid_url' });
  });
  it('skips the body for HEAD', async () => {
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { body: 'x' } });
    const r = await safeFetch('https://good.com/', ctx, { method: 'HEAD' });
    expect(r).toMatchObject({ ok: true, body: '' });
  });
});

describe('SEC-01/02/03/06/07 corpus never opens a connection', () => {
  it.each(corpus.urls.filter((u) => !('accept_host' in u)))('$id $input', async (e) => {
    const { ctx, t, d } = ctxFor(['good.com', '127.0.0.1', 'localhost'], {});
    const r = await safeFetch(e.input, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(e.reason);
    expect(t.calls).toHaveLength(0);
    expect(d.calls).toHaveLength(0);
  });
  it('parser-3 fetches only good.com, never 127.0.0.1', async () => {
    const { ctx, t } = ctxFor(['good.com'], { 'https://good.com/': {} });
    await safeFetch('https://good.com#@127.0.0.1/', ctx);
    expect(t.calls.map((c) => c.url.hostname)).toEqual(['good.com']);
  });
});

describe('SEC-01 DNS answers in blocked ranges', () => {
  it.each(corpus.dns)('$id $host', async (e) => {
    const { ctx, t } = ctxFor([e.host], {}, { [e.host]: e.answers });
    const r = await safeFetch(`https://${e.host}/`, ctx);
    expect(r).toMatchObject({ ok: false, reason: 'blocked_address' });
    expect(t.calls).toHaveLength(0);
  });
  it('mixed A records reject the whole host, not choosing the safe one', async () => {
    const { ctx, t } = ctxFor(
      ['m.good.com'],
      { 'https://m.good.com/': {} },
      { 'm.good.com': [PUBLIC, '10.0.0.1'] },
    );
    expect(await safeFetch('https://m.good.com/', ctx)).toMatchObject({
      reason: 'blocked_address',
    });
    expect(t.calls).toHaveLength(0);
  });
  it('no records, too many records, resolver error, resolver timeout', async () => {
    const many = Array.from({ length: 9 }, (_, i) => `93.184.216.${i + 1}`);
    const { ctx } = ctxFor(['x.good.com', 'y.good.com'], {}, { 'y.good.com': many });
    expect(await safeFetch('https://x.good.com/', ctx)).toMatchObject({ reason: 'dns_no_records' });
    expect(await safeFetch('https://y.good.com/', ctx)).toMatchObject({
      reason: 'dns_too_many_records',
    });
    const boom = {
      ...ctx,
      resolver: async () => {
        throw Object.assign(new Error('x'), { code: 'ESERVFAIL' });
      },
    };
    expect(await safeFetch('https://x.good.com/', boom)).toMatchObject({
      reason: 'dns_failed',
      detail: 'ESERVFAIL',
    });
    const slow = { ...ctx, resolver: () => new Promise<never>(() => undefined) };
    expect(await safeFetch('https://x.good.com/', slow, { dnsTimeoutMs: 10 })).toMatchObject({
      reason: 'dns_failed',
      detail: 'DNS_TIMEOUT',
    });
  });
});

describe('SEC-04 DNS rebinding', () => {
  it('resolves once per hop and connects to the validated address; later private answer is never used', async () => {
    const { ctx, t, d } = ctxFor(
      ['rebind.good.com'],
      { 'https://rebind.good.com/': { body: 'ok' } },
      { 'rebind.good.com': [[PUBLIC], ['127.0.0.1']] },
    );
    const r = await safeFetch('https://rebind.good.com/', ctx);
    expect(r.ok).toBe(true);
    expect(d.calls).toEqual(['rebind.good.com']);
    expect(t.calls[0]!.address).toBe(PUBLIC);
    // a second fetch gets the private answer on its own validation and is rejected
    expect(await safeFetch('https://rebind.good.com/', ctx)).toMatchObject({
      reason: 'blocked_address',
    });
    expect(t.calls).toHaveLength(1);
  });
  it('private-first answer is rejected even if a public one follows', async () => {
    const { ctx, t } = ctxFor(
      ['r.good.com'],
      { 'https://r.good.com/': {} },
      { 'r.good.com': ['127.0.0.1', PUBLIC] },
    );
    expect(await safeFetch('https://r.good.com/', ctx)).toMatchObject({
      reason: 'blocked_address',
    });
    expect(t.calls).toHaveLength(0);
  });
});

describe('SEC-05 redirects', () => {
  const chain = (n: number, target: string) => {
    const routes: Record<string, { status: number; headers: Record<string, string> }> = {};
    for (let i = 1; i < n; i++)
      routes[`https://good.com/h${i}`] = { status: 302, headers: { location: `/h${i + 1}` } };
    routes[`https://good.com/h${n}`] = { status: 302, headers: { location: target } };
    routes['https://good.com/'] = { status: 302, headers: { location: '/h1' } };
    return routes;
  };
  const hopsToTest = [1, 3, 9];
  for (const target of corpus.redirect_targets) {
    for (const hop of hopsToTest) {
      it(`blocks ${target} at hop ${hop}`, async () => {
        const { ctx, t } = ctxFor(['good.com'], chain(hop, target));
        const r = await safeFetch('https://good.com/', ctx, { maxRedirects: 10 });
        expect(r.ok).toBe(false);
        // the dangerous target itself is never requested
        expect(t.calls).toHaveLength(hop + 1);
        expect(t.calls.every((c) => c.url.hostname === 'good.com')).toBe(true);
      });
    }
  }
  it('redirect hostname resolving to private IP is blocked at that hop', async () => {
    const { ctx, t } = ctxFor(
      ['good.com', 'www.good.com'],
      { 'https://good.com/': { status: 301, headers: { location: 'https://www.good.com/' } } },
      { 'www.good.com': ['10.0.0.9'] },
    );
    expect(await safeFetch('https://good.com/', ctx)).toMatchObject({
      ok: false,
      reason: 'blocked_address',
    });
    expect(t.calls).toHaveLength(1);
  });
  it('follows same-site hops (http to https, apex to www) and records each', async () => {
    const { ctx } = ctxFor(['good.com', 'www.good.com'], {
      'http://good.com/': { status: 301, headers: { location: 'https://good.com/' } },
      'https://good.com/': { status: 301, headers: { location: 'https://www.good.com/' } },
      'https://www.good.com/': { body: 'done' },
    });
    const r = await safeFetch('http://good.com/', ctx);
    expect(r).toMatchObject({ ok: true, body: 'done', url: 'https://www.good.com/' });
    expect(r.hops.map((h) => h.status)).toEqual([301, 301, 200]);
  });
  it('max 5 hops by default; 6th redirect fails', async () => {
    const ok = ctxFor(['good.com'], chain(4, 'https://good.com/end'));
    ok.t.calls.length = 0;
    const routes = { ...chain(4, 'https://good.com/end'), 'https://good.com/end': {} };
    expect((await safeFetch('https://good.com/', ctxFor(['good.com'], routes).ctx)).ok).toBe(true); // 5 redirects
    const long = chain(5, 'https://good.com/end');
    long['https://good.com/end'] = {} as never;
    expect(await safeFetch('https://good.com/', ctxFor(['good.com'], long).ctx)).toMatchObject({
      ok: false,
      reason: 'too_many_redirects',
    });
  });
  it('detects loops and missing Location', async () => {
    const loop = ctxFor(['good.com'], {
      'https://good.com/a': { status: 302, headers: { location: '/b' } },
      'https://good.com/b': { status: 302, headers: { location: '/a#frag' } },
    });
    expect(await safeFetch('https://good.com/a', loop.ctx)).toMatchObject({
      reason: 'redirect_loop',
    });
    const nol = ctxFor(['good.com'], { 'https://good.com/': { status: 302 } });
    expect(await safeFetch('https://good.com/', nol.ctx)).toMatchObject({
      reason: 'redirect_invalid',
    });
  });
});

describe('SEC-08 host binding', () => {
  it('unverified start host is never resolved or fetched', async () => {
    const { ctx, t, d } = ctxFor(['good.com'], {});
    expect(await safeFetch('https://other.com/', ctx)).toMatchObject({
      ok: false,
      reason: 'host_not_verified',
      detail: 'external_host_skipped',
    });
    expect(t.calls).toHaveLength(0);
    expect(d.calls).toHaveLength(0);
  });
  it('redirect to an unverified host is recorded as destination, not fetched', async () => {
    const { ctx, t, d } = ctxFor(['good.com'], {
      'https://good.com/p': { status: 301, headers: { location: 'https://elsewhere.com/x' } },
    });
    const r = await safeFetch('https://good.com/p', ctx);
    expect(r).toMatchObject({
      ok: true,
      outcome: 'redirect_external',
      status: 301,
      destination: 'https://elsewhere.com/x',
    });
    expect(t.calls).toHaveLength(1);
    expect(d.calls).toEqual(['good.com']);
  });
  it('Shopify CDN only when allowImageHosts', async () => {
    const dns = { 'cdn.shopify.com': [PUBLIC] };
    const routes = {
      'https://cdn.shopify.com/s/a.jpg': { headers: { 'content-type': 'image/jpeg' } },
    };
    const off = ctxFor(['good.com'], routes, dns);
    expect(
      await safeFetch('https://cdn.shopify.com/s/a.jpg', off.ctx, { method: 'HEAD' }),
    ).toMatchObject({ reason: 'host_not_verified' });
    const on = ctxFor(['good.com'], routes, dns, { allowImageHosts: true });
    expect(
      (await safeFetch('https://cdn.shopify.com/s/a.jpg', on.ctx, { method: 'HEAD' })).ok,
    ).toBe(true);
  });
});

describe('SEC-09 size and time caps', () => {
  it('fails body_too_large over 1 MiB by default', async () => {
    const big = new Uint8Array(1024 * 1024 + 1);
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { body: big } });
    expect(await safeFetch('https://good.com/', ctx)).toMatchObject({
      ok: false,
      reason: 'body_too_large',
    });
  });
  it('stops reading as soon as the cap is crossed (streamed)', async () => {
    let produced = 0;
    const body = async function* () {
      for (let i = 0; i < 1000; i++) {
        produced++;
        yield new Uint8Array(100_000);
      }
    };
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { body } });
    const r = await safeFetch('https://good.com/', ctx);
    expect(r).toMatchObject({ reason: 'body_too_large' });
    expect(produced).toBeLessThanOrEqual(12);
  });
  it('exactly the cap passes; truncate mode returns the prefix', async () => {
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { body: 'a'.repeat(100) } });
    expect(await safeFetch('https://good.com/', ctx, { maxBodyBytes: 100 })).toMatchObject({
      ok: true,
      bytes: 100,
    });
    const t = await safeFetch('https://good.com/', ctx, {
      maxBodyBytes: 40,
      onOverflow: 'truncate',
    });
    expect(t).toMatchObject({ ok: true, bytes: 40, body: 'a'.repeat(40) });
  });
  it('slow-loris: hanging transport times out', async () => {
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { hang: true } });
    expect(await safeFetch('https://good.com/', ctx, { totalTimeoutMs: 30 })).toMatchObject({
      ok: false,
      reason: 'timeout',
    });
  });
  it('slow-loris: body that stalls forever times out', async () => {
    const body = async function* () {
      yield new Uint8Array(10);
      await new Promise(() => undefined);
    };
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { body } });
    expect(await safeFetch('https://good.com/', ctx, { totalTimeoutMs: 30 })).toMatchObject({
      reason: 'timeout',
    });
  });
  it('maps TLS and connection errors', async () => {
    const mk = (code: string) => ({
      ...ctxFor(['good.com'], {}).ctx,
      transport: async () => {
        throw Object.assign(new Error('secret detail'), { code });
      },
    });
    expect(await safeFetch('https://good.com/', mk('CERT_HAS_EXPIRED'))).toMatchObject({
      reason: 'tls_error',
      detail: 'CERT_HAS_EXPIRED',
    });
    expect(await safeFetch('https://good.com/', mk('ECONNRESET'))).toMatchObject({
      reason: 'connect_error',
      detail: 'ECONNRESET',
    });
  });
});

describe('politeness and blocking', () => {
  it('429 with Retry-After is blocked, not a failure, and penalises the limiter', async () => {
    const penalise = vi.fn();
    const limiter = { acquire: async () => ({ release: () => undefined }), penalise };
    const { ctx } = ctxFor(
      ['good.com'],
      { 'https://good.com/': { status: 429, headers: { 'retry-after': '2' } } },
      {},
      { limiter },
    );
    const r = await safeFetch('https://good.com/', ctx);
    expect(r).toMatchObject({ ok: true, outcome: 'blocked', status: 429, retryAfterMs: 2000 });
    expect(penalise).toHaveBeenCalledWith('good.com', 2000);
  });
  it('429 without Retry-After defaults to 60 s', async () => {
    const { ctx } = ctxFor(['good.com'], { 'https://good.com/': { status: 429 } });
    expect(await safeFetch('https://good.com/', ctx)).toMatchObject({ retryAfterMs: 60_000 });
  });
  it('detects password page and challenge pages through the fetcher', async () => {
    const pw = ctxFor(['good.com'], {
      'https://good.com/': { status: 302, headers: { location: '/password' } },
      'https://good.com/password': { body: '<form action="/password">' },
    });
    expect(await safeFetch('https://good.com/', pw.ctx)).toMatchObject({ outcome: 'locked' });
    const cf = ctxFor(['good.com'], {
      'https://good.com/': { status: 403, headers: { 'cf-mitigated': 'challenge' } },
    });
    expect(await safeFetch('https://good.com/', cf.ctx)).toMatchObject({ outcome: 'blocked' });
  });
  it('limiter deferral returns deferred with retryAt and does not connect', async () => {
    const limiter = { acquire: async () => ({ deferUntil: 123456 }) };
    const { ctx, t } = ctxFor(['good.com'], { 'https://good.com/': {} }, {}, { limiter });
    expect(await safeFetch('https://good.com/', ctx)).toMatchObject({
      ok: false,
      reason: 'deferred',
      retryAt: 123456,
    });
    expect(t.calls).toHaveLength(0);
  });
  it('limiter is released after success, failure and redirect', async () => {
    let inflight = 0;
    const limiter = {
      acquire: async () => {
        inflight++;
        return {
          release: () => {
            inflight--;
          },
        };
      },
    };
    const { ctx } = ctxFor(
      ['good.com'],
      {
        'https://good.com/': { status: 301, headers: { location: '/x' } },
        'https://good.com/x': { body: new Uint8Array(2_000_000) },
      },
      {},
      { limiter },
    );
    await safeFetch('https://good.com/', ctx);
    expect(inflight).toBe(0);
  });
  it('memory limiter: concurrency 2 and 250 ms spacing', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const lim = createMemoryLimiter({
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
    });
    const a = await lim.acquire('h');
    const b = await lim.acquire('h');
    expect(sleeps).toEqual([250]);
    let third = false;
    const pending = lim.acquire('h').then((d) => {
      third = true;
      return d;
    });
    await Promise.resolve();
    expect(third).toBe(false);
    if ('release' in a) a.release();
    const c = await pending;
    expect(third).toBe(true);
    lim.penalise?.('h', 5000);
    if ('release' in b) b.release();
    if ('release' in c) c.release();
    await lim.acquire('h');
    expect(sleeps.at(-1)).toBeGreaterThanOrEqual(5000 - 1000);
  });
});

describe('SEC-15 test loopback allowlist cannot be enabled in production', () => {
  const dns = { 't-1.fakestore.test': ['127.0.0.1'] };
  const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
  it('only when NODE_ENV=test and no Vercel env', () => {
    expect(
      isTestLoopbackAllowed('t-1.fakestore.test', 'fakestore.test', env({ NODE_ENV: 'test' })),
    ).toBe(true);
    expect(
      isTestLoopbackAllowed(
        't-1.fakestore.test',
        'fakestore.test',
        env({ NODE_ENV: 'test', VERCEL_ENV: 'production' }),
      ),
    ).toBe(false);
    expect(
      isTestLoopbackAllowed(
        't-1.fakestore.test',
        'fakestore.test',
        env({ NODE_ENV: 'production' }),
      ),
    ).toBe(false);
    expect(isTestLoopbackAllowed('evil.test', 'fakestore.test', env({ NODE_ENV: 'test' }))).toBe(
      false,
    );
    expect(isTestLoopbackAllowed('t-1.fakestore.test', undefined, env({ NODE_ENV: 'test' }))).toBe(
      false,
    );
  });
  it('loopback allowed for the suffix under vitest, but never other private ranges', async () => {
    const ok = ctxFor(['t-1.fakestore.test'], { 'https://t-1.fakestore.test/': {} }, dns, {
      testLoopbackSuffix: 'fakestore.test',
    });
    expect((await safeFetch('https://t-1.fakestore.test/', ok.ctx)).ok).toBe(true);
    const meta = ctxFor(
      ['t-1.fakestore.test'],
      {},
      { 't-1.fakestore.test': ['169.254.169.254'] },
      { testLoopbackSuffix: 'fakestore.test' },
    );
    expect(await safeFetch('https://t-1.fakestore.test/', meta.ctx)).toMatchObject({
      reason: 'blocked_address',
    });
  });
  it('production env ignores the flag and keeps loopback blocked', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    try {
      const { ctx, t } = ctxFor(
        ['t-1.fakestore.test'],
        { 'https://t-1.fakestore.test/': {} },
        dns,
        { testLoopbackSuffix: 'fakestore.test' },
      );
      expect(await safeFetch('https://t-1.fakestore.test/', ctx)).toMatchObject({
        reason: 'blocked_address',
      });
      expect(t.calls).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
