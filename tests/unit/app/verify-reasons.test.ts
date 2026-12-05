import { describe, expect, it } from 'vitest';
import {
  agoText,
  maskToken,
  reasonCopy,
} from '../../../src/app/(app)/sites/[siteId]/verify/reasons';

describe('verification failure copy', () => {
  it('explains a password-protected storefront and points to DNS', () => {
    const c = reasonCopy('locked', 'meta');
    expect(c.title).toMatch(/password protected/i);
    expect(c.body).toMatch(/DNS record method/);
    expect(c.suggestSwitch).toBe(true);
  });
  it('explains an external redirect', () => {
    expect(reasonCopy('redirect_external', 'meta').body).toMatch(/exact primary domain/);
  });
  it('treats DNS lookup timeouts as retryable', () => {
    const c = reasonCopy('dns_unavailable', 'dns');
    expect(c.body).toMatch(/Try again in a minute/);
    expect(c.suggestSwitch).toBe(false);
  });
  it.each(['status_403', 'status_429', 'blocked'])('%s says the store blocked the check', (r) => {
    expect(reasonCopy(r, 'meta').title).toMatch(/blocked our check/);
  });
  it('never returns an empty message for unknown reasons', () => {
    expect(reasonCopy('weird', 'dns').title.length).toBeGreaterThan(5);
    expect(reasonCopy(undefined, 'meta').body).toMatch(/Check now/);
  });
  it('masks the token except the first 6 characters', () => {
    const m = maskToken('abcdefghijklmnop');
    expect(m.startsWith('abcdef')).toBe(true);
    expect(m).not.toContain('ghij');
  });
  it('formats how long ago the last check ran', () => {
    expect(agoText(1000)).toBe('just now');
    expect(agoText(30_000)).toBe('30 seconds ago');
    expect(agoText(61_000)).toBe('1 minute ago');
  });
});
