import { brand, hostOfUrl } from '@/config/brand';
import { describe, expect, it } from 'vitest';
import {
  buildAppCsp,
  buildMarketingCsp,
  can,
  createSlidingWindowLimiter,
  hostKind,
  isFixtureMode,
  isMarketingPath,
  isPublicAppPath,
  isSelfAuthenticatedPath,
  safeNext,
} from '@/lib/auth';

const cfg = { appUrl: brand.appUrl, marketingUrl: brand.marketingUrl };

describe('safeNext (open redirect guard)', () => {
  it.each([
    ['/sites/1/issues?x=1', '/sites/1/issues?x=1'],
    ['//evil.example', '/sites'],
    ['https://evil.example', '/sites'],
    ['/\\evil.example', '/sites'],
    ['/ok\nbad', '/sites'],
    [null, '/sites'],
    ['', '/sites'],
  ])('%s -> %s', (input, expected) => expect(safeNext(input)).toBe(expected));
});

describe('host structure (D9)', () => {
  it('classifies hosts', () => {
    expect(hostKind(hostOfUrl(brand.marketingUrl), cfg)).toBe('marketing');
    expect(hostKind(hostOfUrl(brand.appUrl), cfg)).toBe('app');
    // Moving hosts is config only: the same logic follows any configured pair.
    const moved = { appUrl: 'https://app.example.test', marketingUrl: 'https://example.test' };
    expect(hostKind('example.test', moved)).toBe('marketing');
    expect(hostKind('app.example.test', moved)).toBe('app');
    expect(hostKind(hostOfUrl(brand.marketingUrl), moved)).toBe('dev');
    expect(hostKind('localhost:3000', cfg)).toBe('dev');
    expect(hostKind('preview-abc.vercel.app', cfg)).toBe('dev');
  });
  it('knows marketing, public and self-authenticated paths', () => {
    expect(isMarketingPath('/')).toBe(true);
    expect(isMarketingPath('/pricing')).toBe(true);
    expect(isMarketingPath('/legal/terms')).toBe(true);
    expect(isMarketingPath('/sites')).toBe(false);
    expect(isMarketingPath('/pricingx')).toBe(false);
    expect(isPublicAppPath('/login')).toBe(true);
    expect(isPublicAppPath('/auth/callback')).toBe(true);
    expect(isPublicAppPath('/sites')).toBe(false);
    expect(isSelfAuthenticatedPath('/api/webhooks/polar')).toBe(true);
    expect(isSelfAuthenticatedPath('/api/internal/tick')).toBe(true);
    expect(isSelfAuthenticatedPath('/api/other')).toBe(false);
  });
});

describe('fixture mode is never implicit and never on production', () => {
  it('requires the explicit flag', () => {
    expect(isFixtureMode({})).toBe(false);
    expect(isFixtureMode({ KLYROO_UI_FIXTURES: '1' })).toBe(true);
  });
  it('refuses Vercel production', () => {
    expect(isFixtureMode({ KLYROO_UI_FIXTURES: '1', VERCEL_ENV: 'production' })).toBe(false);
  });
});

describe('CSP', () => {
  it('app policy uses the nonce, strict-dynamic and no unsafe-inline scripts', () => {
    const csp = buildAppCsp({ nonce: 'abc', supabaseUrl: 'https://proj.supabase.co' });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-eval/);
    expect(csp).toContain('connect-src');
    expect(csp).toContain('https://proj.supabase.co');
    expect(csp).toContain('wss://proj.supabase.co');
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).toContain("img-src 'self' data: blob:");
  });
  it('allows unsafe-eval only in development', () => {
    expect(buildAppCsp({ nonce: 'n', dev: true })).toContain("'unsafe-eval'");
    expect(buildAppCsp({ nonce: 'n', dev: false })).not.toContain("'unsafe-eval'");
  });
  it('marketing policy is header-only and still locks framing and objects', () => {
    const csp = buildMarketingCsp({ appUrl: `${brand.appUrl}/login` });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('form-action');
    expect(csp).toContain(brand.appUrl);
    expect(csp).not.toContain('nonce-');
  });
});

describe('auth throttle (AUTH-05)', () => {
  it('blocks after the limit within the window and recovers after it', () => {
    const l = createSlidingWindowLimiter(3, 1000);
    expect([1, 2, 3, 4].map(() => l.hit('k', 0))).toEqual([true, true, true, false]);
    expect(l.hit('other', 0)).toBe(true);
    expect(l.hit('k', 1500)).toBe(true);
  });
});

describe('role matrix (AUTH-06 UI side)', () => {
  it('matches 05-security.md', () => {
    expect(can('viewer', 'view')).toBe(true);
    expect(can('viewer', 'triage_issues')).toBe(false);
    expect(can('member', 'triage_issues')).toBe(true);
    expect(can('member', 'manage_sites')).toBe(false);
    expect(can('admin', 'manage_sites')).toBe(true);
    expect(can('admin', 'manage_billing')).toBe(false);
    expect(can('owner', 'manage_billing')).toBe(true);
    expect(can('owner', 'delete_org')).toBe(true);
  });
});
