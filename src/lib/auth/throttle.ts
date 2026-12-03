/**
 * Best-effort in-memory sliding window for login, signup and reset (AUTH-05). Per server instance only;
 * the Postgres counter from 05-security.md replaces `defaultAuthLimiter` when that RPC lands.
 */
export interface Limiter {
  /** Returns true when the attempt is allowed and records it. */
  hit(key: string, now?: number): boolean;
}

export function createSlidingWindowLimiter(max: number, windowMs: number): Limiter {
  const hits = new Map<string, number[]>();
  return {
    hit(key, now = Date.now()) {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.every((t) => now - t >= windowMs)) hits.delete(k);
      }
      return true;
    },
  };
}

const WINDOW = 15 * 60 * 1000;
export const ipLimiter = createSlidingWindowLimiter(10, WINDOW);
export const accountLimiter = createSlidingWindowLimiter(5, WINDOW);

export function allowAuthAttempt(ip: string, account: string): boolean {
  const a = ipLimiter.hit(`ip:${ip}`);
  const b = accountLimiter.hit(`acct:${account.toLowerCase()}`);
  return a && b;
}
