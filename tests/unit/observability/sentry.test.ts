import { describe, expect, it } from 'vitest';
import { buildAppCsp } from '@/lib/auth/csp';
import {
  captureError,
  captureJobError,
  scrubEvent,
  scrubString,
  scrubUrl,
  sentryOptions,
} from '@/lib/observability';

describe('Sentry wiring (REL-13)', () => {
  it('REL-13 no DSN means no options, so Sentry.init is never called; a non-https DSN is ignored', () => {
    expect(sentryOptions({})).toBeNull();
    expect(sentryOptions({ SENTRY_DSN: 'http://k@example.com/1' })).toBeNull();
    expect(
      sentryOptions({ NEXT_PUBLIC_SENTRY_DSN: 'https://k@o1.ingest.sentry.io/1' }),
    ).toMatchObject({
      dsn: 'https://k@o1.ingest.sentry.io/1',
      sendDefaultPii: false,
    });
  });

  it('REL-13 reporting helpers are no-ops without an initialised client', () => {
    expect(() => captureError(new Error('x'), { siteId: 's', jobId: 1 })).not.toThrow();
    expect(() => captureJobError({ id: 5, site_id: 'abc', kind: 'url' }, 'boom')).not.toThrow();
  });

  it('REL-13 scrubs emails, tokens, keys, DB URLs and truncates long strings', () => {
    const t = '0'.repeat(64);
    const s = scrubString(
      `owner@shop.com Bearer abcdefghijkl sk_live_abcdefgh12 postgres://u:p@h/db token ${t} klyroo-verify=abcdefabcdefabcdef12`,
    );
    for (const leak of [
      'owner@shop.com',
      'abcdefghijkl',
      'sk_live',
      'postgres://',
      t,
      'klyroo-verify=abc',
    ])
      expect(s).not.toContain(leak);
    expect(scrubString('a'.repeat(2000)).length).toBeLessThan(600);
  });

  it('REL-13 events lose request bodies, headers, cookies, query strings, emails and page content', () => {
    const e = scrubEvent({
      request: {
        url: 'https://app.example.com/invite?token=secret123',
        headers: { cookie: 'sb=1', authorization: 'Bearer x' },
        cookies: { a: '1' },
        data: { password: 'p' },
        query_string: 'token=secret123',
      },
      user: { id: 'u1', email: 'a@b.com', ip_address: '1.2.3.4' },
      extra: { html: '<html>page</html>', note: 'mail a@b.com', nested: { Authorization: 'x' } },
      message: 'failed for a@b.com',
      exception: { values: [{ value: 'bad token ' + '1'.repeat(64) }] },
      breadcrumbs: [{ message: 'GET a@b.com', data: { body: 'x' } }],
      server_name: 'host',
    });
    expect(JSON.stringify(e)).not.toMatch(/secret123|a@b\.com|cookie|<html>|1\.2\.3\.4|"host"/);
    expect(e.user).toEqual({ id: 'u1' });
    expect(e.request).toEqual({ url: 'https://app.example.com/invite' });
    expect(scrubUrl('/sites/1?x=2#y')).toBe('/sites/1');
  });

  it('REL-13 CSP connect-src allows the DSN ingest host (regional hosts included)', () => {
    const csp = buildAppCsp({ nonce: 'n', sentryDsn: 'https://k@o1.ingest.us.sentry.io/9' });
    expect(csp).toMatch(/connect-src [^;]*https:\/\/o1\.ingest\.us\.sentry\.io/);
    expect(buildAppCsp({ nonce: 'n' })).not.toContain('o1.ingest.us');
  });
});
