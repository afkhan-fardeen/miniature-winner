import { describe, expect, it } from 'vitest';
import { sanitiseProps, setAnalyticsSink, track } from '@/app/_data/analytics';

describe('analytics stubs', () => {
  it('drops PII-like keys and values', () => {
    expect(
      sanitiseProps({
        site_id: 's1',
        domain: 'shop.example.com',
        email: 'a@b.co',
        method: 'password',
        note: 'x@y.com',
        page: '/products/x',
        count: 3,
        enabled: true,
      }),
    ).toEqual({ site_id: 's1', method: 'password', count: 3, enabled: true });
  });
  it('sends sanitised props to the sink', () => {
    const seen: unknown[] = [];
    setAnalyticsSink((e, p) => seen.push([e, p]));
    track('site_added', { has_shopify_signals: true, domain: 'x.example.com' });
    expect(seen).toEqual([['site_added', { has_shopify_signals: true }]]);
    setAnalyticsSink(() => undefined);
  });
});
