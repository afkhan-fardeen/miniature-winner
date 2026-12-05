import { describe, expect, it, vi } from 'vitest';
import type { FetchResult } from '@/lib/fetcher/types';
import {
  applyReverification,
  type VerificationLifecycle,
  checkDnsTxt,
  checkMetaTag,
  dnsRecordName,
  dnsRecordValue,
  extractVerificationMetas,
  generateVerificationToken,
  isTokenExpired,
  runVerification,
  tokensEqual,
  TOKEN_TTL_MS,
} from '@/lib/security/verification';

const TOKEN = generateVerificationToken();
const okPage = (
  body: string,
  extra: Partial<Extract<FetchResult, { ok: true }>> = {},
): FetchResult => ({
  ok: true,
  outcome: 'ok',
  status: 200,
  url: 'https://shop.example.com/',
  headers: {},
  body,
  bytes: body.length,
  hops: [],
  ...extra,
});

describe('SEC-12 token generation', () => {
  it('is 256-bit base64url and unique', () => {
    expect(TOKEN).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateVerificationToken()).not.toBe(TOKEN);
  });
  it('uses 32 bytes from the injected rng', () => {
    const rng = vi.fn((n: number) => new Uint8Array(n).fill(255));
    expect(generateVerificationToken(rng)).toBe(Buffer.alloc(32, 255).toString('base64url'));
    expect(rng).toHaveBeenCalledWith(32);
  });
  it('expires after 14 days', () => {
    expect(isTokenExpired(0, TOKEN_TTL_MS - 1)).toBe(false);
    expect(isTokenExpired(0, TOKEN_TTL_MS)).toBe(true);
  });
  it('compares in constant time and rejects length mismatch', () => {
    expect(tokensEqual('abc', 'abc')).toBe(true);
    expect(tokensEqual('abc', 'abd')).toBe(false);
    expect(tokensEqual('abc', 'abcd')).toBe(false);
  });
});

describe('SEC-12 DNS TXT check', () => {
  const good = async () => [['klyroo-verify=' + TOKEN]];
  it('queries _klyroo.<host>', async () => {
    const r = vi.fn(good);
    await checkDnsTxt({ host: 'Shop.Example.com.', token: TOKEN, resolvers: [r] });
    expect(r).toHaveBeenCalledWith('_klyroo.shop.example.com');
    expect(dnsRecordName('x.com')).toBe('_klyroo.x.com');
    expect(dnsRecordValue('t')).toBe('klyroo-verify=t');
  });
  it('passes if any resolver returns the exact value, including split chunks', async () => {
    const half = Math.floor(TOKEN.length / 2);
    const split = async () => [['klyroo-verify=' + TOKEN.slice(0, half), TOKEN.slice(half)]];
    const fail = async () => {
      throw Object.assign(new Error('x'), { code: 'ESERVFAIL' });
    };
    expect(
      (await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [fail, split] })).outcome,
    ).toBe('verified');
  });
  it('another org token or near-miss value does not verify', async () => {
    const other = async () => [
      ['klyroo-verify=' + generateVerificationToken()],
      ['klyroo-verify=' + TOKEN + 'x'],
      [' klyroo-verify=' + TOKEN],
    ];
    expect(
      (await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [other, other] })).outcome,
    ).toBe('missing');
  });
  it('NXDOMAIN/NODATA on all resolvers is a definite miss', async () => {
    const nx = async () => {
      throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
    };
    const nd = async () => {
      throw Object.assign(new Error('x'), { code: 'ENODATA' });
    };
    expect((await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [nx, nd] })).outcome).toBe(
      'missing',
    );
  });
  it('SERVFAIL or timeout is inconclusive, never a strike', async () => {
    const sf = async () => {
      throw Object.assign(new Error('x'), { code: 'ESERVFAIL' });
    };
    const nx = async () => {
      throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
    };
    expect((await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [sf, sf] })).outcome).toBe(
      'inconclusive',
    );
    expect((await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [sf, nx] })).outcome).toBe(
      'missing',
    );
    expect((await checkDnsTxt({ host: 'a.com', token: TOKEN, resolvers: [] })).outcome).toBe(
      'inconclusive',
    );
  });
});

describe('SEC-12 meta tag check', () => {
  const tag = (c: string) => `<meta name="klyroo-site-verification" content="${c}">`;
  it('extracts across attribute order, quotes and case', () => {
    const html = `<head><META CONTENT='${TOKEN}' NAME=klyroo-site-verification /></head>`;
    expect(extractVerificationMetas(html)).toEqual([TOKEN]);
  });
  it('ignores comments, scripts, and body content', () => {
    const html = `<head><!-- ${tag(TOKEN)} --><script>var s='${tag(TOKEN)}'</script></head><body>${tag(TOKEN)}</body>`;
    expect(extractVerificationMetas(html)).toEqual([]);
  });
  it('verifies exact match via injected fetcher limited to the single host', async () => {
    const fetchHomepage = vi.fn(async () => okPage(`<html><head>${tag(TOKEN)}</head></html>`));
    const r = await checkMetaTag({ host: 'Shop.Example.com', token: TOKEN, fetchHomepage });
    expect(r.outcome).toBe('verified');
    expect(fetchHomepage).toHaveBeenCalledWith('https://shop.example.com/', [
      'shop.example.com',
      'www.shop.example.com',
    ]);
  });
  it('different or partial token is missing', async () => {
    for (const c of [TOKEN + 'x', TOKEN.slice(1), generateVerificationToken(), '']) {
      const r = await checkMetaTag({
        host: 'a.com',
        token: TOKEN,
        fetchHomepage: async () => okPage(`<head>${tag(c)}</head>`),
      });
      expect(r.outcome).toBe('missing');
    }
  });
  it('fetch errors, blocked, external redirect and 5xx are inconclusive', async () => {
    const cases: FetchResult[] = [
      { ok: false, reason: 'timeout', url: 'x', hops: [] },
      okPage('', { outcome: 'blocked', status: 403 }),
      okPage('', { outcome: 'redirect_external', status: 301 }),
      okPage('', { status: 503 }),
      okPage('', { outcome: 'locked' }),
    ];
    for (const c of cases) {
      expect(
        (await checkMetaTag({ host: 'a.com', token: TOKEN, fetchHomepage: async () => c })).outcome,
      ).toBe('inconclusive');
    }
  });
  it('token on a password page still verifies', async () => {
    const r = await checkMetaTag({
      host: 'a.com',
      token: TOKEN,
      fetchHomepage: async () => okPage(`<head>${tag(TOKEN)}</head>`, { outcome: 'locked' }),
    });
    expect(r.outcome).toBe('verified');
  });
});

describe('SEC-12 runVerification', () => {
  const deps = (dns: 'ok' | 'miss', meta: 'ok' | 'miss') => ({
    txtResolvers: [async () => (dns === 'ok' ? [['klyroo-verify=' + TOKEN]] : [['nope']])],
    fetchHomepage: async () =>
      okPage(
        meta === 'ok'
          ? `<head><meta name="klyroo-site-verification" content="${TOKEN}"></head>`
          : '<head></head>',
      ),
  });
  it('reports the method that passed', async () => {
    expect(
      (
        await runVerification({
          host: 'a.com',
          token: TOKEN,
          tokenCreatedAt: Date.now(),
          deps: deps('ok', 'miss'),
        })
      ).method,
    ).toBe('dns');
    expect(
      (
        await runVerification({
          host: 'a.com',
          token: TOKEN,
          tokenCreatedAt: Date.now(),
          deps: deps('miss', 'ok'),
        })
      ).method,
    ).toBe('meta');
  });
  it('missing only when all methods miss; expired token never verifies', async () => {
    expect(
      (
        await runVerification({
          host: 'a.com',
          token: TOKEN,
          tokenCreatedAt: Date.now(),
          deps: deps('miss', 'miss'),
        })
      ).outcome,
    ).toBe('missing');
    const old = Date.now() - TOKEN_TTL_MS - 1;
    expect(
      (
        await runVerification({
          host: 'a.com',
          token: TOKEN,
          tokenCreatedAt: old,
          deps: deps('ok', 'ok'),
        })
      ).outcome,
    ).toBe('inconclusive');
  });
});

describe('SEC-12 lapse lifecycle', () => {
  const day = 86_400_000;
  const fresh: VerificationLifecycle = { state: 'verified', strikes: 0, lapsingSince: null };
  it('inconclusive adds no strike; pass resets', () => {
    expect(applyReverification({ ...fresh, strikes: 2 }, 'inconclusive', 0).strikes).toBe(2);
    expect(applyReverification({ ...fresh, strikes: 2 }, 'verified', 0)).toEqual(fresh);
  });
  it('three misses -> lapsing; seven days later -> lapsed; pass restores', () => {
    let s = fresh;
    s = applyReverification(s, 'missing', 0);
    s = applyReverification(s, 'missing', day);
    expect(s.state).toBe('verified');
    s = applyReverification(s, 'missing', 2 * day);
    expect(s).toMatchObject({ state: 'lapsing', strikes: 3, lapsingSince: 2 * day });
    expect(applyReverification(s, 'inconclusive', 8 * day).state).toBe('lapsing');
    s = applyReverification(s, 'missing', 9 * day);
    expect(s.state).toBe('lapsed');
    expect(applyReverification(s, 'verified', 10 * day)).toEqual(fresh);
  });
});
