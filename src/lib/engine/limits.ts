import type { PlanTier } from '@/lib/db/types';
import { ENGINE } from './config';

export const PLAN_CAPS: Record<PlanTier, { sites: number; urls: number; watchlist: number }> = {
  starter: { sites: 1, urls: 500, watchlist: ENGINE.WATCHLIST_CAPS.starter },
  growth: { sites: 3, urls: 5000, watchlist: ENGINE.WATCHLIST_CAPS.growth },
  scale: { sites: 10, urls: 25000, watchlist: ENGINE.WATCHLIST_CAPS.scale },
};

export interface CapResource {
  id: string;
  path: string;
  watchlisted: boolean;
  pinned?: boolean;
  excluded?: boolean;
  /** Sitemap lastmod (ISO) used as the final tie-breaker, newest first. */
  lastmod?: string | null;
  isNavCollection?: boolean;
}

/**
 * Selection order when the catalog exceeds the URL cap (04-engine.md): watchlist, homepage, nav collections,
 * merchant-pinned, then lastmod descending. Returns ids to monitor; everything else becomes `over_limit` (SCH-06).
 * Excluded resources never take a slot.
 */
export function selectMonitored(
  resources: CapResource[],
  cap: number,
): { monitored: string[]; overLimit: string[] } {
  const rank = (r: CapResource): number =>
    r.watchlisted ? 0 : r.path === '/' ? 1 : r.isNavCollection ? 2 : r.pinned ? 3 : 4;
  const sorted = resources
    .filter((r) => !r.excluded)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (b.lastmod ?? '').localeCompare(a.lastmod ?? '') ||
        a.path.localeCompare(b.path),
    );
  const n = Math.max(cap, 0);
  return {
    monitored: sorted.slice(0, n).map((r) => r.id),
    overLimit: sorted.slice(n).map((r) => r.id),
  };
}

export function canAddWatchlist(plan: PlanTier, current: number): boolean {
  return current < PLAN_CAPS[plan].watchlist;
}
export function canAddSite(plan: PlanTier, currentSites: number): boolean {
  return currentSites < PLAN_CAPS[plan].sites;
}

/** Org-wide URL budget left after counting monitored resources across all sites (the cap is pooled). */
export function urlsRemaining(plan: PlanTier, monitoredAcrossOrg: number): number {
  return Math.max(0, PLAN_CAPS[plan].urls - monitoredAcrossOrg);
}
