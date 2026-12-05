import { describe, expect, it } from 'vitest';
import { allowAuthAttemptDb, type RateLimitStore } from '@/lib/ratelimit';
import { clientIpFrom } from '@/lib/security';

function memoryStore(): RateLimitStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    async hit(bucket, max) {
      const n = counts.get(bucket) ?? 0;
      if (n >= max) return false;
      counts.set(bucket, n + 1);
      return true;
    },
  };
}

describe('SEC-37 DB-backed auth throttle', () => {
  it('AUTH-05 allows 5 attempts per account and IP, then blocks; another IP is not locked out by the first', async () => {
    const s = memoryStore();
    for (let i = 0; i < 5; i++)
      expect(await allowAuthAttemptDb('1.1.1.1', 'Victim@Example.com', s)).toBe(true);
    expect(await allowAuthAttemptDb('1.1.1.1', 'victim@example.com', s)).toBe(false);
    // the real owner on another address still gets in: no cross-IP lockout
    expect(await allowAuthAttemptDb('2.2.2.2', 'victim@example.com', s)).toBe(true);
  });

  it('AUTH-05 a single IP is capped across accounts (20) and an account across IPs (40)', async () => {
    const s = memoryStore();
    for (let i = 0; i < 20; i++) await allowAuthAttemptDb('3.3.3.3', `u${i}@example.com`, s);
    expect(await allowAuthAttemptDb('3.3.3.3', 'u99@example.com', s)).toBe(false);
    const s2 = memoryStore();
    let blocked = 0;
    for (let i = 0; i < 45; i++)
      if (!(await allowAuthAttemptDb(`9.9.9.${i}`, 'target@example.com', s2))) blocked++;
    expect(blocked).toBe(5);
  });

  it('SEC-41 client IP prefers platform headers and ignores non-IP values', () => {
    const h = (m: Record<string, string>) => (n: string) => m[n];
    expect(
      clientIpFrom(h({ 'x-vercel-forwarded-for': '203.0.113.5', 'x-forwarded-for': '6.6.6.6' })),
    ).toBe('203.0.113.5');
    expect(clientIpFrom(h({ 'x-forwarded-for': 'evil, 1.2.3.4' }))).toBe('unknown');
    expect(clientIpFrom(h({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('1.2.3.4');
    expect(clientIpFrom(h({}))).toBe('unknown');
  });
});
