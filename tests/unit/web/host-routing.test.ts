import { describe, expect, it } from 'vitest';
import { brand, brandConfig, hostOfUrl } from '@/config/brand';
import {
  COMPANY_PREFIX,
  hostConfigFromEnv,
  hostKind,
  isCompanyPath,
  isMarketingPath,
  resolveHostRoute,
  type HostConfig,
} from '@/lib/auth';

const cfg: HostConfig = {
  appUrl: brand.appUrl,
  marketingUrl: brand.marketingUrl,
  parentUrl: brand.parentUrl,
};
const kind = (url: string) => hostKind(hostOfUrl(url), cfg);

describe('host kinds (driven by src/config/brand.ts)', () => {
  it('maps the three production hosts', () => {
    expect(kind(brand.parentUrl)).toBe('company');
    expect(kind(brand.marketingUrl)).toBe('marketing');
    expect(kind(brand.appUrl)).toBe('app');
  });
  it('treats localhost, *.vercel.app previews and unknown hosts as dev', () => {
    for (const h of [
      'localhost:3000',
      '127.0.0.1:3000',
      'klyroo-abc.vercel.app',
      'evil.test',
      null,
    ]) {
      expect(hostKind(h, cfg)).toBe('dev');
    }
  });
  it('follows configured hosts, so moving domains is config only', () => {
    const c = brandConfig({
      NEXT_PUBLIC_PARENT_URL: 'https://klyroo.test/',
      NEXT_PUBLIC_MARKETING_URL: 'https://sentinel.klyroo.test',
      NEXT_PUBLIC_APP_URL: 'https://app.sentinel.klyroo.test',
    });
    const moved = { appUrl: c.appUrl, marketingUrl: c.marketingUrl, parentUrl: c.parentUrl };
    expect(hostKind('klyroo.test', moved)).toBe('company');
    expect(hostKind('sentinel.klyroo.test', moved)).toBe('marketing');
    expect(hostKind('app.sentinel.klyroo.test', moved)).toBe('app');
    expect(hostKind(hostOfUrl(brand.parentUrl), moved)).toBe('dev');
  });
  it('reads NEXT_PUBLIC_PARENT_URL and falls back to the brand default', () => {
    expect(hostConfigFromEnv({}).parentUrl).toBe(brand.parentUrl);
    expect(hostConfigFromEnv({ NEXT_PUBLIC_PARENT_URL: 'https://x.test' }).parentUrl).toBe(
      'https://x.test',
    );
  });
  it('without a parent URL no host is classified as company', () => {
    const noParent = { appUrl: cfg.appUrl, marketingUrl: cfg.marketingUrl };
    expect(hostKind(hostOfUrl(brand.parentUrl), noParent)).toBe('dev');
  });
});

describe('path classification', () => {
  it('knows the Sentinel marketing routes and the company preview path', () => {
    for (const p of ['/', '/pricing', '/bot', '/docs/verify-domain', '/legal/terms', '/scan']) {
      expect(isMarketingPath(p)).toBe(true);
    }
    expect(isMarketingPath('/security')).toBe(true);
    expect(isMarketingPath('/how-monitoring-works')).toBe(true);
    expect(isMarketingPath('/sites')).toBe(false);
    expect(isMarketingPath('/login')).toBe(false);
    expect(isCompanyPath(COMPANY_PREFIX)).toBe(true);
    expect(isCompanyPath('/_companyx')).toBe(false);
  });
});

describe('resolveHostRoute', () => {
  const r = (k: Parameters<typeof resolveHostRoute>[0], p: string, s = '') =>
    resolveHostRoute(k, p, s, cfg);

  it('apex serves the company landing by rewriting / (URL stays /)', () => {
    expect(r('company', '/')).toEqual({ action: 'rewrite', path: COMPANY_PREFIX });
  });
  it('apex sends Sentinel pages to the marketing host and app pages to the app host', () => {
    expect(r('company', '/pricing', '?x=1')).toEqual({
      action: 'redirect',
      to: `${brand.marketingUrl}/pricing?x=1`,
      status: 308,
    });
    expect(r('company', '/login')).toEqual({
      action: 'redirect',
      to: `${brand.appUrl}/login`,
      status: 308,
    });
    expect(r('company', COMPANY_PREFIX)).toEqual({
      action: 'redirect',
      to: `${brand.parentUrl}/`,
      status: 308,
    });
  });
  it('marketing host serves marketing paths, sends app paths to the app host', () => {
    for (const p of ['/', '/pricing', '/bot', '/scan', '/security']) {
      expect(r('marketing', p)).toEqual({ action: 'next' });
    }
    expect(r('marketing', '/sites/1/issues', '?a=b')).toEqual({
      action: 'redirect',
      to: `${brand.appUrl}/sites/1/issues?a=b`,
      status: 308,
    });
    expect(r('marketing', COMPANY_PREFIX).action).toBe('redirect');
  });
  it('app host sends / to /sites and marketing paths to the marketing host', () => {
    expect(r('app', '/')).toEqual({ action: 'redirect', to: '/sites', status: 307 });
    expect(r('app', '/pricing')).toEqual({
      action: 'redirect',
      to: `${brand.marketingUrl}/pricing`,
      status: 308,
    });
    expect(r('app', '/sites')).toEqual({ action: 'next' });
    expect(r('app', '/login')).toEqual({ action: 'next' });
  });
  it('dev and preview hosts serve everything, including the company preview prefix', () => {
    for (const p of ['/', '/pricing', '/sites', '/login', COMPANY_PREFIX]) {
      expect(r('dev', p)).toEqual({ action: 'next' });
    }
  });
});
