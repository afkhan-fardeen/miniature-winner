import { describe, expect, it } from 'vitest';
import corpus from '../../fixtures/ssrf/corpus.json';
import { isDenyListedHost, normaliseSiteHost, validateTargetUrl } from '@/lib/security/url';

describe('SSRF corpus through validateTargetUrl', () => {
  const group = (ids: string[]) => corpus.urls.filter((u) => ids.some((p) => u.id.startsWith(p)));

  it.each(group(['ipv4', 'ipv6']))('SEC-01/02 rejects $id $input', (e) => {
    const r = validateTargetUrl(e.input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(e.reason);
  });

  it.each(group(['obf']))('SEC-03 rejects obfuscated $id $input', (e) => {
    const r = validateTargetUrl(e.input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(e.reason);
  });

  it.each(group(['parser']))('SEC-06 parser differential $id $input', (e) => {
    const r = validateTargetUrl(e.input);
    if ('accept_host' in e) {
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.host).toBe(e.accept_host);
    } else {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe(e.reason);
    }
  });

  it.each(group(['scheme', 'port']))('SEC-07 schemes and ports $id $input', (e) => {
    const r = validateTargetUrl(e.input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(e.reason);
  });

  it('every corpus entry is covered by a group above', () => {
    const covered = ['ipv4', 'ipv6', 'obf', 'parser', 'scheme', 'port'];
    for (const u of corpus.urls) expect(covered.some((p) => u.id.startsWith(p))).toBe(true);
  });
});

describe('validateTargetUrl accepts normal targets', () => {
  it('lowercases, strips trailing dot and fragment, allows default ports', () => {
    const r = validateTargetUrl('HTTPS://Shop.Example.COM.:443/Products/a?x=1#frag');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.host).toBe('shop.example.com');
      expect(r.url.hash).toBe('');
    }
    expect(validateTargetUrl('http://shop.example.com:80/').ok).toBe(true);
  });
  it('converts IDN to punycode', () => {
    const r = validateTargetUrl('https://bücher.example/');
    expect(r.ok && r.host).toBe('xn--bcher-kva.example');
  });
  it('resolves relative redirects against a base', () => {
    const r = validateTargetUrl('/collections/all', 'https://shop.example.com/a');
    expect(r.ok && r.url.toString()).toBe('https://shop.example.com/collections/all');
  });
  it('rejects empty and oversized input', () => {
    expect(validateTargetUrl('').ok).toBe(false);
    expect(validateTargetUrl('https://a.com/' + 'a'.repeat(5000)).ok).toBe(false);
  });
});

describe('normaliseSiteHost and deny-list', () => {
  it('accepts bare and URL forms', () => {
    expect(normaliseSiteHost(' Shop.Example.com. ')).toEqual({
      ok: true,
      host: 'shop.example.com',
    });
    expect(normaliseSiteHost('https://shop.example.com/x?y')).toEqual({
      ok: true,
      host: 'shop.example.com',
    });
  });
  it.each([
    '127.0.0.1',
    '10.0.0.1:80',
    'example.com:8080',
    'user@example.com',
    'localhost',
    '[::1]',
    '',
  ])('rejects %s', (s) => expect(normaliseSiteHost(s).ok).toBe(false));
  it('matches deny-list by suffix', () => {
    expect(isDenyListedHost('a.victim.com', ['victim.com'])).toBe(true);
    expect(isDenyListedHost('notvictim.com', ['victim.com'])).toBe(false);
  });
});
