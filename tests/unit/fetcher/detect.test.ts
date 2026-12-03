import { describe, expect, it } from 'vitest';
import { classifyResponse, parseRetryAfter } from '@/lib/fetcher/detect';

const c = (status: number, body = '', headers: Record<string, string> = {}, finalPath = '/') =>
  classifyResponse({ status, body, headers, finalPath });

describe('classifyResponse', () => {
  it('429 is blocked', () => expect(c(429)).toBe('blocked'));
  it('403 challenge markers are blocked; plain 403 is ok (a real result)', () => {
    expect(c(403, '', { 'cf-mitigated': 'challenge' })).toBe('blocked');
    expect(c(403, '<title>Just a moment...</title>')).toBe('blocked');
    expect(c(403, '<script src="/cdn-cgi/challenge-platform/h/b">')).toBe('blocked');
    expect(c(403, 'Forbidden')).toBe('ok');
  });
  it('password page by path or form', () => {
    expect(c(200, '', {}, '/password')).toBe('locked');
    expect(c(200, '<form method="post" action="/password">')).toBe('locked');
    expect(c(200, '<form action="/cart">')).toBe('ok');
  });
  it('5xx with Retry-After or maintenance page is inconclusive; plain 500 is ok', () => {
    expect(c(503, '', { 'retry-after': '30' })).toBe('inconclusive');
    expect(c(503, 'Down for maintenance')).toBe('inconclusive');
    expect(c(500, 'oops')).toBe('ok');
    expect(c(404)).toBe('ok');
  });
});

describe('parseRetryAfter', () => {
  it('seconds, dates, junk, clamping', () => {
    expect(parseRetryAfter('5')).toBe(5000);
    expect(
      parseRetryAfter('Wed, 21 Oct 2015 07:28:10 GMT', Date.parse('Wed, 21 Oct 2015 07:28:00 GMT')),
    ).toBe(10_000);
    expect(
      parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('Thu, 22 Oct 2015 07:28:00 GMT')),
    ).toBe(0);
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter(undefined)).toBeUndefined();
    expect(parseRetryAfter('999999')).toBe(3_600_000);
  });
});
