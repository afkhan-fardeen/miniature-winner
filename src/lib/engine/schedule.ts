import { createHash } from 'node:crypto';
import type { CheckKind, PlanTier } from '@/lib/db/types';
import { ENGINE } from './config';

export type Tier = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';

/** Lower runs first in claim_jobs. P0 is never shed; P3 shed first. */
export const PRIORITY = { confirmation: 5, P0: 10, P1: 30, P2: 60, P3: 100 } as const;

export interface CheckSpec {
  kind: CheckKind;
  tier: Tier;
  intervalSeconds: number;
  priority: number;
}

export interface ResourceSchedule {
  kind: 'product' | 'collection' | 'page';
  watchlisted: boolean;
  important: boolean;
}

const H = 3600;
const M = 60;

/** Checks (kind, tier, interval, priority) to create for a resource (04-engine.md "Scheduling tiers"). */
export function checksForResource(r: ResourceSchedule): CheckSpec[] {
  const out: CheckSpec[] = [];
  if (r.watchlisted || r.important) {
    out.push({
      kind: 'url',
      tier: 'T0',
      intervalSeconds: ENGINE.T0_INTERVAL_MIN * M,
      priority: PRIORITY.P0,
    });
    out.push({
      kind: 'seo',
      tier: 'T0',
      intervalSeconds: ENGINE.T0_INTERVAL_MIN * M,
      priority: PRIORITY.P0,
    });
  } else {
    out.push({
      kind: 'url',
      tier: 'T2',
      intervalSeconds: ENGINE.SWEEP_INTERVAL_H * H,
      priority: PRIORITY.P3,
    });
    out.push({
      kind: 'seo',
      tier: 'T2',
      intervalSeconds: ENGINE.SEO_INTERVAL_H * H,
      priority: PRIORITY.P3,
    });
  }
  if (r.kind === 'product') {
    out.push({
      kind: 'img',
      tier: 'T3',
      intervalSeconds:
        (r.watchlisted ? ENGINE.IMG_WATCHLIST_INTERVAL_H : ENGINE.IMG_DEFAULT_INTERVAL_H) * H,
      priority: PRIORITY.P2,
    });
  }
  return out;
}

/** Redirect checks exist only for expected and retired URLs. */
export function redirectCheck(): CheckSpec {
  return {
    kind: 'rdr',
    tier: 'T4',
    intervalSeconds: ENGINE.RDR_INTERVAL_H * H,
    priority: PRIORITY.P2,
  };
}

/** Site-level sitemap diff: 15 min, Starter 60 min. */
export function sitemapCheck(plan: PlanTier): CheckSpec {
  const min =
    plan === 'starter' ? ENGINE.SITEMAP_INTERVAL_STARTER_MIN : ENGINE.SITEMAP_INTERVAL_MIN;
  return { kind: 'prs', tier: 'T1', intervalSeconds: min * M, priority: PRIORITY.P1 };
}

/** Stable per-resource offset in [0, interval): `hash(resource_id) mod interval`, so load spreads over the window (SCH-07). */
export function jitterSeconds(resourceId: string, intervalSeconds: number): number {
  const h = createHash('sha256').update(resourceId).digest();
  return h.readUInt32BE(0) % Math.max(1, intervalSeconds);
}

/** First `next_due_at` for a new check: spread across the interval by the hash jitter. */
export function firstDueAt(now: Date, resourceId: string, intervalSeconds: number): Date {
  return new Date(now.getTime() + jitterSeconds(resourceId, intervalSeconds) * 1000);
}

/** Shed load in order P3, P2, P1; P0 and confirmations are never shed (REL-09). */
export function shedPriorities(queueDepth: number, threshold: number): number[] {
  if (queueDepth <= threshold) return [];
  if (queueDepth <= threshold * 2) return [PRIORITY.P3];
  if (queueDepth <= threshold * 4) return [PRIORITY.P3, PRIORITY.P2];
  return [PRIORITY.P3, PRIORITY.P2, PRIORITY.P1];
}

/** Workers for a tick: min(10, ceil(queued / 150)). */
export function workersFor(queued: number): number {
  return Math.min(ENGINE.MAX_WORKERS, Math.ceil(Math.max(0, queued) / ENGINE.JOBS_PER_WORKER));
}
