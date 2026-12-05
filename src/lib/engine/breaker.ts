/**
 * Site-down circuit breaker (URL-08, 06-reliability.md "Telling their outage from ours").
 * When most of a site's URL checks are failing with site-level symptoms (5xx, timeouts), one Critical
 * SITE.UNREACHABLE issue replaces the per-URL issues.
 */
import type { Queryable } from '@/lib/db/queryable';
import type { EngineConfig } from './config';
import type { ConditionCode, Finding } from './types';

/** Symptoms that say "the site", not "this page". A 404 on one URL never counts. */
const SITE_LEVEL: ReadonlySet<ConditionCode> = new Set(['URL.5XX', 'URL.TIMEOUT']);

export const isSiteLevelSymptom = (f: Pick<Finding, 'code'>): boolean => SITE_LEVEL.has(f.code);

export interface SiteHealthCounts {
  failing: number;
  total: number;
}

/** Pure decision: enough URL checks failing, and a large enough share of the site's URL checks. */
export function siteDownTripped(
  c: SiteHealthCounts,
  cfg: Pick<EngineConfig, 'SITE_DOWN_MIN_FAILING' | 'SITE_DOWN_RATIO'>,
): boolean {
  return (
    c.total > 0 &&
    c.failing >= cfg.SITE_DOWN_MIN_FAILING &&
    c.failing / c.total >= cfg.SITE_DOWN_RATIO
  );
}

/** URL checks of the site that failed or are suspect inside the burst window; the current check always counts. */
export async function siteHealthCounts(
  tx: Queryable,
  siteId: string,
  currentCheckId: string,
  now: Date,
  windowMin: number,
): Promise<SiteHealthCounts> {
  const r = await tx.query<{ failing: number; total: number }>(
    `select count(*) filter (where c.id = $2::uuid
                              or (c.last_outcome in ('fail', 'suspect') and c.last_run_at >= $3::timestamptz))::int as failing,
            count(*)::int as total
       from public.checks c
       join public.resources r on r.id = c.resource_id
      where c.site_id = $1::uuid and c.kind = 'url' and c.enabled and r.state = 'active' and r.monitored`,
    [siteId, currentCheckId, new Date(now.getTime() - windowMin * 60_000).toISOString()],
  );
  return r.rows[0] ?? { failing: 0, total: 0 };
}
