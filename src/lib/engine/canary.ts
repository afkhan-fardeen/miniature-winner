/**
 * Control probes and the cross-site outage breaker (06-reliability.md "Telling their outage from ours", URL-08 global).
 * A failure is only confirmed (and alerted) when our own network looks healthy:
 *  1. a manual or automatic breaker flag (`system_flags.breaker.global`) is not set;
 *  2. at least one control URL answers through the SSRF-safe fetcher;
 *  3. fewer than 60% of the sites checked in the last 10 minutes are failing (needs 5 or more sites). When tripped
 *     the flag holds for 10 minutes, so a wave of "everything is down" never turns into a wave of alerts.
 */
import type { Queryable } from '@/lib/db/queryable';
import { safeFetch } from '@/lib/fetcher';
import type { FetchContext, FetchOptions, FetchResult } from '@/lib/fetcher';

export const DEFAULT_CONTROL_URLS = [
  'https://www.google.com/generate_204',
  'https://www.cloudflare.com/cdn-cgi/trace',
];
export const GLOBAL_BREAKER = {
  windowMin: 10,
  minSites: 5,
  ratio: 0.6,
  holdMin: 10,
  cacheMs: 30_000,
} as const;

export function controlUrlsFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const v = (env.CANARY_URLS ?? '').trim();
  if (v === 'off') return [];
  const list = v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('https://'));
  return list.length ? list : DEFAULT_CONTROL_URLS;
}

export async function globalOutageTripped(
  db: Queryable,
  now: Date,
): Promise<{ tripped: boolean; sites: number; failing: number }> {
  const r = await db.query<{ sites: number; failing: number }>(
    `select count(distinct c.site_id)::int as sites,
            count(distinct c.site_id) filter (where c.last_outcome in ('fail', 'suspect', 'error'))::int as failing
       from public.checks c
      where c.kind = 'url' and c.last_run_at >= $1::timestamptz`,
    [new Date(now.getTime() - GLOBAL_BREAKER.windowMin * 60_000).toISOString()],
  );
  const { sites = 0, failing = 0 } = r.rows[0] ?? {};
  return {
    tripped: sites >= GLOBAL_BREAKER.minSites && failing / sites >= GLOBAL_BREAKER.ratio,
    sites,
    failing,
  };
}

export function createCanary(opts: {
  db: Queryable;
  urls?: string[];
  fetch?: (url: string, ctx: FetchContext, o?: FetchOptions) => Promise<FetchResult>;
  fetchCtx?: Partial<FetchContext>;
  now?: () => Date;
}): () => Promise<boolean> {
  const urls = opts.urls ?? controlUrlsFromEnv();
  const f = opts.fetch ?? safeFetch;
  const now = opts.now ?? (() => new Date());
  let cache: { at: number; ok: boolean } | null = null;
  return async () => {
    const t = now().getTime();
    if (cache && t - cache.at < GLOBAL_BREAKER.cacheMs) return cache.ok;
    const ok = await (async () => {
      try {
        const flag = await opts.db.query<{ until: string | null }>(
          `select value->>'until' as until from public.system_flags where key = 'breaker.global'`,
        );
        const until = flag.rows[0]?.until;
        if (until && new Date(until).getTime() > t) return false;
        if (urls.length > 0) {
          let reachable = false;
          for (const u of urls) {
            const host = new URL(u).hostname;
            const r = await f(
              u,
              { verifiedHosts: [host], ...opts.fetchCtx },
              {
                maxBodyBytes: 16_384,
                onOverflow: 'truncate',
                totalTimeoutMs: 4000,
                maxRedirects: 1,
              },
            );
            if (r.ok && r.status < 500) {
              reachable = true;
              break;
            }
          }
          if (!reachable) return false;
        }
        const g = await globalOutageTripped(opts.db, now());
        if (g.tripped) {
          await opts.db.query(
            `insert into public.system_flags (key, value) values ('breaker.global', $1::jsonb)
             on conflict (key) do update set value = excluded.value, updated_at = now()`,
            [
              JSON.stringify({
                until: new Date(t + GLOBAL_BREAKER.holdMin * 60_000).toISOString(),
                sites: g.sites,
                failing: g.failing,
              }),
            ],
          );
          return false;
        }
        return true;
      } catch {
        return true; // a broken breaker must never suppress real alerts on its own
      }
    })();
    cache = { at: t, ok };
    return ok;
  };
}
