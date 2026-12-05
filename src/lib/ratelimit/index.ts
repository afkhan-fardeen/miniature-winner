/**
 * Database-backed sliding-window rate limiting (SEC-37). The window lives in Postgres (public.rate_limit_hit,
 * migration 11), so it survives serverless restarts and is shared by every instance. When the database is not
 * reachable the limiter degrades to the per-instance in-memory window rather than locking everyone out.
 */
import { getEnginePool } from '@/lib/db';
import type { Queryable } from '@/lib/db/queryable';
import { createSlidingWindowLimiter, type Limiter } from '@/lib/auth/throttle';

export interface RateLimitStore {
  /** True when the hit is allowed (and recorded). */
  hit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
}

export function createPgRateLimitStore(db: Queryable): RateLimitStore {
  return {
    async hit(bucket, max, windowSeconds) {
      const r = await db.query<{ ok: boolean }>(
        'select public.rate_limit_hit($1::text, $2::int, $3::int) as ok',
        [bucket.slice(0, 200), max, windowSeconds],
      );
      return r.rows[0]?.ok === true;
    },
  };
}

/** Store with a per-instance fallback used only when the primary store throws. */
export function withFallback(
  primary: RateLimitStore,
  onError?: (e: unknown) => void,
): RateLimitStore {
  const memory = new Map<string, Limiter>();
  return {
    async hit(bucket, max, windowSeconds) {
      try {
        return await primary.hit(bucket, max, windowSeconds);
      } catch (e) {
        onError?.(e);
        const key = `${max}/${windowSeconds}`;
        let l = memory.get(key);
        if (!l) memory.set(key, (l = createSlidingWindowLimiter(max, windowSeconds * 1000)));
        return l.hit(bucket);
      }
    },
  };
}

let shared: RateLimitStore | undefined;
/** Production store over the engine pool; lazily created so builds and tests never need DATABASE_URL_ENGINE. */
export function defaultRateLimitStore(): RateLimitStore {
  shared ??= withFallback({
    hit: (b, m, w) => createPgRateLimitStore(getEnginePool()).hit(b, m, w),
  });
  return shared;
}

const AUTH_WINDOW_S = 15 * 60;

/**
 * Login, signup and reset throttle. Three buckets so an attacker cannot lock a victim out from another address:
 * 20 per IP, 5 per (account, IP), and a high 40 per account across all IPs to bound distributed guessing.
 */
export async function allowAuthAttemptDb(
  ip: string,
  account: string,
  store: RateLimitStore = defaultRateLimitStore(),
): Promise<boolean> {
  const acct = account.toLowerCase().slice(0, 254);
  const results = [
    await store.hit(`auth:ip:${ip}`, 20, AUTH_WINDOW_S),
    await store.hit(`auth:pair:${acct}:${ip}`, 5, AUTH_WINDOW_S),
    await store.hit(`auth:acct:${acct}`, 40, AUTH_WINDOW_S),
  ];
  return results.every(Boolean);
}
