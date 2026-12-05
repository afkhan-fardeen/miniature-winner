import { describe, expect, it, vi } from 'vitest';
import type { FetchResult } from '@/lib/fetcher/types';
import { dohResolveTxt, parseTxtData } from '@/lib/fetcher/doh';
import {
  checkDnsTxt,
  checkMetaTag,
  createTxtResolvers,
  generateVerificationToken,
  runVerification,
  siteHostPair,
} from '@/lib/security/verification';
import { createVerificationService } from '@/app/_data/ports';

const TOKEN = generateVerificationToken();
const tag = `<head><meta name="klyroo-site-verification" content="${TOKEN}"></head>`;
const page = (
  body: string,
  extra: Partial<Extract<FetchResult, { ok: true }>> = {},
): FetchResult => ({
  ok: true,
  outcome: 'ok',
  status: 200,
  url: 'https://www.shop.com/',
  headers: {},
  body,
  bytes: body.length,
  hops: [],
  ...extra,
});
const fail = (reason: 'timeout' | 'dns_failed'): FetchResult => ({
  ok: false,
  reason,
  url: 'x',
  hops: [],
});
const json = (o: unknown) => page(JSON.stringify(o));

describe('meta check with www/apex', () => {
  it('pairs apex and www', () => {
    expect(siteHostPair('Shop.com')).toEqual(['shop.com', 'www.shop.com']);
    expect(siteHostPair('www.shop.com')).toEqual(['www.shop.com', 'shop.com']);
  });
  it('allows both hosts so apex -> www redirects are followed and the final page verifies', async () => {
    const f = vi.fn(async (_u: string, hosts: string[]) => {
      expect(hosts).toEqual(['shop.com', 'www.shop.com']);
      return page(tag);
    });
    expect((await checkMetaTag({ host: 'shop.com', token: TOKEN, fetchHomepage: f })).outcome).toBe(
      'verified',
    );
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('tries the counterpart when the first URL fails', async () => {
    const f = vi.fn(async (u: string) => (u === 'https://shop.com/' ? fail('timeout') : page(tag)));
    expect((await checkMetaTag({ host: 'shop.com', token: TOKEN, fetchHomepage: f })).outcome).toBe(
      'verified',
    );
    expect(f.mock.calls.map((c) => c[0])).toEqual(['https://shop.com/', 'https://www.shop.com/']);
  });
  it('reports locked for a password page without the tag', async () => {
    const r = await checkMetaTag({
      host: 'shop.com',
      token: TOKEN,
      fetchHomepage: async () => page('<form action="/password">', { outcome: 'locked' }),
    });
    expect(r).toEqual({ outcome: 'inconclusive', detail: 'locked' });
  });
  it('reports redirect_external, blocked, status and fetch reasons', async () => {
    const d = async (res: FetchResult) =>
      (await checkMetaTag({ host: 'a.com', token: TOKEN, fetchHomepage: async () => res })).detail;
    expect(await d(page('', { outcome: 'redirect_external', status: 301 }))).toBe(
      'redirect_external',
    );
    expect(await d(page('', { outcome: 'blocked', status: 403 }))).toBe('blocked');
    expect(await d(page('', { status: 503 }))).toBe('status_503');
    expect(await d(fail('timeout'))).toBe('timeout');
  });
  it('prefers locked over a plain failure of the other host', async () => {
    const f = async (u: string) =>
      u === 'https://a.com/' ? fail('dns_failed') : page('', { outcome: 'locked' });
    expect((await checkMetaTag({ host: 'a.com', token: TOKEN, fetchHomepage: f })).detail).toBe(
      'locked',
    );
  });
});

describe('DoH fallback', () => {
  const ep = 'https://dns.google/resolve';
  it('parses quoted chunks and joins them', async () => {
    expect(parseTxtData('"klyroo-verify=ab" "cd"')).toEqual(['klyroo-verify=ab', 'cd']);
    const r = await dohResolveTxt(ep, '_klyroo.shop.com', async () =>
      json({
        Status: 0,
        Answer: [
          { type: 16, data: '"klyroo-verify=ab" "cd"' },
          { type: 5, data: 'x' },
        ],
      }),
    );
    expect(r).toEqual([['klyroo-verify=ab', 'cd']]);
  });
  it('maps NXDOMAIN, empty answer and transport failure to codes', async () => {
    const code = async (res: FetchResult) =>
      dohResolveTxt(ep, 'n', async () => res).catch((e: { code: string }) => e.code);
    expect(await code(json({ Status: 3 }))).toBe('ENOTFOUND');
    expect(await code(json({ Status: 0 }))).toBe('ENODATA');
    expect(await code(json({ Status: 2 }))).toBe('EDOH');
    expect(await code(fail('timeout'))).toBe('EDOH');
    expect(await code(page('not json'))).toBe('EDOH');
  });
  it('verifies via DoH when UDP times out', async () => {
    const udp = async () => {
      throw Object.assign(new Error('t'), { code: 'ETIMEOUT' });
    };
    const doh = createTxtResolvers([], {
      dohFetch: async () =>
        json({ Status: 0, Answer: [{ type: 16, data: `"klyroo-verify=${TOKEN}"` }] }),
    });
    const r = await checkDnsTxt({ host: 'shop.com', token: TOKEN, resolvers: [udp, udp, ...doh] });
    expect(r.outcome).toBe('verified');
  });
  it('NXDOMAIN from one healthy DoH resolver is missing even if the others fail', async () => {
    const udp = async () => {
      throw Object.assign(new Error('t'), { code: 'ETIMEOUT' });
    };
    let n = 0;
    const doh = createTxtResolvers([], {
      dohFetch: async () => (n++ === 0 ? fail('timeout') : json({ Status: 3 })),
    });
    const r = await checkDnsTxt({ host: 'shop.com', token: TOKEN, resolvers: [udp, udp, ...doh] });
    expect(r).toEqual({ outcome: 'missing', detail: 'txt_absent' });
  });
  it('all resolvers failing is dns_unavailable', async () => {
    const doh = createTxtResolvers([], { dohFetch: async () => fail('timeout') });
    const r = await checkDnsTxt({ host: 'shop.com', token: TOKEN, resolvers: doh });
    expect(r).toEqual({ outcome: 'inconclusive', detail: 'dns_unavailable' });
  });
});

describe('service surfaces the reason', () => {
  const base = { host: 'shop.com', token: TOKEN, tokenCreatedAt: Date.now() };
  it('meta locked', async () => {
    const s = createVerificationService({
      txtResolvers: [],
      fetchHomepage: async () => page('', { outcome: 'locked' }),
    });
    const r = await s.check({ ...base, method: 'meta' });
    expect(r).toMatchObject({ outcome: 'inconclusive', reason: 'locked' });
  });
  it('dns unavailable, missing and verified', async () => {
    const bad = async () => {
      throw Object.assign(new Error('t'), { code: 'ETIMEOUT' });
    };
    const ok = async () => [[`klyroo-verify=${TOKEN}`]];
    expect(
      (await createVerificationService({ txtResolvers: [bad] }).check({ ...base, method: 'dns' }))
        .reason,
    ).toBe('dns_unavailable');
    expect(
      (
        await createVerificationService({ txtResolvers: [async () => [['x']]] }).check({
          ...base,
          method: 'dns',
        })
      ).reason,
    ).toBe('txt_absent');
    const v = await createVerificationService({ txtResolvers: [ok] }).check({
      ...base,
      method: 'dns',
    });
    expect(v.outcome).toBe('verified');
    expect(v.reason).toBeUndefined();
  });
  it('expired token', async () => {
    const r = await runVerification({
      host: 'a.com',
      token: TOKEN,
      tokenCreatedAt: 0,
      deps: { txtResolvers: [], fetchHomepage: async () => page('') },
    });
    expect(r.reason).toBe('token_expired');
  });
});

describe('myshopify.com -> primary domain', () => {
  const redirect = (): FetchResult =>
    page('', {
      outcome: 'redirect_external',
      status: 301,
      url: 'https://seissense-gcc.myshopify.com/',
      destination: 'https://gcc.seissense.com/',
    });
  it('follows to the store domain when the final page carries the exact token and reports it', async () => {
    const calls: [string, string[]][] = [];
    const f = async (u: string, hosts: string[]) => {
      calls.push([u, hosts]);
      return u.startsWith('https://gcc.seissense.com') ? page(tag) : redirect();
    };
    const r = await checkMetaTag({
      host: 'seissense-gcc.myshopify.com',
      token: TOKEN,
      fetchHomepage: f,
    });
    expect(r).toEqual({ outcome: 'verified', detail: 'redirected_to=gcc.seissense.com' });
    expect(calls[1]).toEqual(['https://gcc.seissense.com/', ['gcc.seissense.com']]);
  });
  it('does not verify when the destination lacks the tag or has a different token', async () => {
    const wrong = `<head><meta name="klyroo-site-verification" content="${generateVerificationToken()}"></head>`;
    for (const body of ['<head></head>', wrong]) {
      const f = async (u: string) => (u.startsWith('https://gcc.') ? page(body) : redirect());
      const r = await checkMetaTag({
        host: 'seissense-gcc.myshopify.com',
        token: TOKEN,
        fetchHomepage: f,
      });
      expect(r).toEqual({ outcome: 'inconclusive', detail: 'redirect_external' });
    }
  });
  it('ignores non-https destinations and a destination that redirects again', async () => {
    const http = async () =>
      page('', {
        outcome: 'redirect_external',
        status: 301,
        destination: 'http://gcc.seissense.com/',
      });
    expect(
      (await checkMetaTag({ host: 'a.myshopify.com', token: TOKEN, fetchHomepage: http })).outcome,
    ).toBe('inconclusive');
    const chain = async () => redirect();
    expect(
      (await checkMetaTag({ host: 'a.myshopify.com', token: TOKEN, fetchHomepage: chain })).outcome,
    ).toBe('inconclusive');
  });
});
