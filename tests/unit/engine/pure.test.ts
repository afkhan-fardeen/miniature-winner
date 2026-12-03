import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { afterFailedAttempt, confirmationPlan } from '@/lib/engine/confirm';
import { healthScore, scoreIsStale } from '@/lib/engine/health';
import {
  alertDedupeKey,
  escalationDue,
  isFlapping,
  passCounts,
  recurrenceAction,
  shouldCollapse,
} from '@/lib/engine/lifecycle';
import { severityFor } from '@/lib/engine/severity';
import { diffSitemap } from '@/lib/engine/sitemap';
import { runTick } from '@/lib/engine/tick';
import { runWorker } from '@/lib/engine/worker';
import { makeEnv, type Env } from './env';

const mid = () => 0.5; // zero jitter

describe('confirmation policy', () => {
  it('Critical deterministic: 2 attempts, +60 s; transient: 3 attempts, third at +240 s; Warning/Info: 2 attempts 10 min apart', () => {
    expect(confirmationPlan('critical', false, undefined, mid)).toEqual({
      attemptsRequired: 2,
      delaysS: [60],
    });
    expect(confirmationPlan('critical', true, undefined, mid)).toEqual({
      attemptsRequired: 3,
      delaysS: [60, 180],
    });
    expect(confirmationPlan('warning', true, undefined, mid)).toEqual({
      attemptsRequired: 2,
      delaysS: [600],
    });
    expect(confirmationPlan('info', false, undefined, mid).delaysS).toEqual([600]);
    const j = confirmationPlan('critical', false, undefined, () => 0.999).delaysS[0]!;
    expect(j).toBeGreaterThanOrEqual(60);
    expect(j).toBeLessThanOrEqual(75);
  });

  it('decides confirm, recheck or dismiss after each failed attempt', () => {
    const p = confirmationPlan('critical', true, undefined, mid);
    expect(afterFailedAttempt(p, 1, true)).toEqual({
      action: 'recheck',
      delayS: 60,
      nextAttempt: 2,
    });
    expect(afterFailedAttempt(p, 2, true)).toEqual({
      action: 'recheck',
      delayS: 180,
      nextAttempt: 3,
    });
    expect(afterFailedAttempt(p, 3, true)).toEqual({ action: 'confirm' });
    expect(afterFailedAttempt(p, 2, false)).toEqual({ action: 'dismiss', reason: 'disagreed' });
  });
});

describe('severity rules', () => {
  it('follows the 04-engine.md table for important and other resources', () => {
    const s = (code: Parameters<typeof severityFor>[0]['code'], imp: boolean, flags = {}) =>
      severityFor({ code, flags }, imp);
    expect(s('URL.404', true)).toBe('critical');
    expect(s('URL.404', false)).toBe('warning');
    expect(s('IMG.MISSING', true, { primaryImage: true })).toBe('critical');
    expect(s('IMG.MISSING', true)).toBe('warning');
    expect(s('IMG.MISSING', false)).toBe('info'); // deliberate narrowing of D6
    expect(s('SEO.ROBOTS', true, { noindex: true })).toBe('critical');
    expect(s('SEO.ROBOTS', true)).toBe('warning');
    expect(s('SEO.CANONICAL', false, { offDomain: true })).toBe('warning');
    expect(s('SEO.TITLE', false)).toBe('info');
    expect(s('SEO.CASE_ONLY', true)).toBe('info');
    expect(s('SEO.TITLE', true, { volatile: true })).toBe('info');
    expect(severityFor({ code: 'URL.404' }, true, { 'URL.404': 'info' })).toBe('info'); // merchant override
  });
});

describe('lifecycle helpers', () => {
  const t = (iso: string) => new Date(iso);
  it('hysteresis gap, reopen window, flapping, escalation and alert dedupe keys', () => {
    expect(passCounts('critical', t('2026-01-01T00:00:00Z'), t('2026-01-01T00:05:00Z'))).toBe(
      false,
    );
    expect(passCounts('critical', t('2026-01-01T00:00:00Z'), t('2026-01-01T00:11:00Z'))).toBe(true);
    expect(passCounts('warning', t('2026-01-01T00:00:00Z'), t('2026-01-01T00:01:00Z'))).toBe(true);
    expect(recurrenceAction(t('2026-01-01T00:00:00Z'), t('2026-01-06T00:00:00Z'))).toBe('reopen');
    expect(recurrenceAction(t('2026-01-01T00:00:00Z'), t('2026-02-05T00:00:00Z'))).toBe('new_row');
    const now = t('2026-01-01T12:00:00Z');
    expect(
      isFlapping(
        [t('2026-01-01T10:00:00Z'), t('2026-01-01T11:00:00Z'), t('2026-01-01T11:30:00Z')],
        now,
      ),
    ).toBe(true);
    expect(isFlapping([t('2025-12-30T10:00:00Z'), t('2026-01-01T11:00:00Z')], now)).toBe(false);
    expect(escalationDue('critical', t('2026-01-01T00:00:00Z'), 0, t('2026-01-02T00:01:00Z'))).toBe(
      true,
    );
    expect(escalationDue('critical', t('2026-01-01T00:00:00Z'), 3, t('2026-02-02T00:00:00Z'))).toBe(
      false,
    );
    expect(escalationDue('warning', t('2026-01-01T00:00:00Z'), 0, t('2026-02-02T00:00:00Z'))).toBe(
      false,
    );
    expect(alertDedupeKey('i1', 'reopened', now)).toBe(
      alertDedupeKey('i1', 'reopened', t('2026-01-01T12:30:00Z')),
    );
    expect(alertDedupeKey('i1', 'reopened', now)).not.toBe(
      alertDedupeKey('i1', 'reopened', t('2026-01-01T13:30:00Z')),
    );
    expect(alertDedupeKey('i1', 'created', now)).toBe('i1:created:once');
  });

  it('storm collapse: more than 5 same-code issues within 10 minutes', () => {
    const now = t('2026-01-01T12:00:00Z');
    const at = (m: number) => new Date(now.getTime() - m * 60_000);
    expect(shouldCollapse([1, 2, 3, 4, 5].map(at), now)).toBe(false);
    expect(shouldCollapse([1, 2, 3, 4, 5, 6].map(at), now)).toBe(true);
    expect(shouldCollapse([1, 2, 3, 4, 5, 20].map(at), now)).toBe(false);
  });

  it('sitemap breaker: more than max(20, 10%) vanishing, or an empty set, is suspect', () => {
    const big = new Set(Array.from({ length: 1000 }, (_, i) => `/p${i}`));
    expect(diffSitemap(big, new Set([...big].slice(0, 950))).suspect).toBe(false);
    expect(diffSitemap(big, new Set([...big].slice(0, 850))).suspect).toBe(true);
    expect(diffSitemap(new Set(['/a', '/b']), new Set()).suspect).toBe(true);
    expect(diffSitemap(new Set(['/a', '/b']), new Set(['/a'])).suspect).toBe(false);
  });
});

describe('health score', () => {
  const issue = (
    code: string,
    severity: 'critical' | 'warning' | 'info',
    status: 'open' | 'acknowledged' | 'ignored' | 'resolved' = 'open',
    important = false,
  ) => ({ code, severity, status, important });
  it('base points, importance x2, 25% for repeats, per-code caps, status weights', () => {
    expect(healthScore([]).score).toBe(100);
    expect(healthScore([issue('URL.404', 'critical')]).score).toBe(85);
    expect(healthScore([issue('URL.404', 'critical', 'open', true)]).score).toBe(70);
    expect(
      healthScore([issue('URL.404', 'critical'), issue('URL.404', 'critical')]).penalty,
    ).toBeCloseTo(18.75);
    expect(
      healthScore(Array.from({ length: 20 }, () => issue('URL.404', 'critical'))).penalty,
    ).toBe(30); // cap
    expect(
      healthScore(Array.from({ length: 20 }, () => issue('SEO.TITLE', 'warning', 'open', true)))
        .penalty,
    ).toBe(12);
    expect(healthScore([issue('URL.404', 'critical', 'acknowledged')]).penalty).toBe(7.5);
    expect(
      healthScore([
        issue('URL.404', 'critical', 'ignored'),
        issue('URL.404', 'critical', 'resolved'),
        issue('SEO.CASE_ONLY', 'info'),
      ]).score,
    ).toBe(100);
    const many = ['A', 'B', 'C', 'D']
      .map((c) => Array.from({ length: 10 }, () => issue(`URL.${c}`, 'critical')))
      .flat();
    expect(healthScore(many).score).toBe(0); // floored
    expect(
      healthScore([
        issue('URL.404', 'critical'),
        issue('IMG.MISSING', 'warning'),
      ]).contributions.map((c) => c.code),
    ).toEqual(['URL.404', 'IMG.MISSING']);
  });
  it('staleness: older than 2x the scan interval', () => {
    const now = new Date('2026-01-01T12:00:00Z');
    expect(scoreIsStale(new Date('2026-01-01T11:00:00Z'), 3_600_000, now)).toBe(false);
    expect(scoreIsStale(new Date('2026-01-01T09:00:00Z'), 3_600_000, now)).toBe(true);
    expect(scoreIsStale(null, 3_600_000, now)).toBe(true);
  });
});

describe('engine role grants (least privilege)', () => {
  let env: Env;
  beforeEach(async () => {
    env = await makeEnv();
  }, 60_000);
  afterEach(async () => env.pg.close());

  it('SCH-09 tick, worker, confirmation and issue upsert all run as the engine role', async () => {
    const r = await env.addResource('/products/e', { watchlisted: true });
    env.store.status('/products/e', 404);
    await env.pg.exec('set role engine');
    await env.pg.exec(`update public.checks set next_due_at = now() - interval '1 second'`);
    const t = await runTick(env.deps);
    expect(t.enqueued).toBe(1);
    await runWorker(env.deps, { workerId: 'w' });
    await env.pg.exec(`update public.jobs set run_after = now() where status = 'queued'`);
    await runWorker(env.deps, { workerId: 'w' });
    await env.pg.exec('reset role');
    expect(await env.issues()).toHaveLength(1);
    expect(r.resourceId).toBeTruthy();
  });
});
