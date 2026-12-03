import type { HostLimiter, LimiterDecision } from './types';

export interface MemoryLimiterOptions {
  concurrency?: number; // default 2
  spacingMs?: number; // default 250
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * In-process per-host limiter: at most `concurrency` in flight, request starts spaced by
 * `spacingMs`, doubling per penalty up to 4 s, and Retry-After honoured via a not-before time.
 * Production uses the Postgres token bucket; this one backs tests and single-process use.
 */
export function createMemoryLimiter(opts: MemoryLimiterOptions = {}): HostLimiter {
  const concurrency = opts.concurrency ?? 2;
  const spacing = opts.spacingMs ?? 250;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const state = new Map<string, { inflight: number; next: number; penalty: number }>();
  const waiters = new Map<string, Array<() => void>>();
  const get = (h: string) => {
    let s = state.get(h);
    if (!s) state.set(h, (s = { inflight: 0, next: 0, penalty: 0 }));
    return s;
  };
  return {
    async acquire(host): Promise<LimiterDecision> {
      const s = get(host);
      while (s.inflight >= concurrency) {
        await new Promise<void>((r) => {
          const q = waiters.get(host) ?? [];
          q.push(r);
          waiters.set(host, q);
        });
      }
      s.inflight++;
      const start = Math.max(now(), s.next);
      s.next = start + Math.min(spacing * 2 ** s.penalty, 4000);
      const wait = start - now();
      if (wait > 0) await sleep(wait);
      let done = false;
      return {
        release() {
          if (done) return;
          done = true;
          s.inflight--;
          waiters.get(host)?.shift()?.();
        },
      };
    },
    penalise(host, retryAfterMs) {
      const s = get(host);
      s.penalty = Math.min(s.penalty + 1, 4);
      s.next = Math.max(s.next, now() + retryAfterMs);
    },
  };
}
