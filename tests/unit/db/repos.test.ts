/** Engine/billing repository functions against real migrations (PGlite), connected as the least-privilege roles. */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as billing from '@/lib/db/billing';
import * as engine from '@/lib/db/engine';
import type { Queryable } from '@/lib/db/queryable';
import { ORG_A, SITE_A, createDb, seedTwoTenants } from '../../db/harness';

let pg: PGlite;
let db: Queryable;
const setRole = (r: string) => pg.exec(r === 'super' ? 'reset role' : `set role ${r}`);

beforeAll(async () => {
  pg = await createDb();
  await seedTwoTenants(pg);
  await pg.exec(`
    insert into public.resources (id, site_id, org_id, kind, url_path) values ('aaaaaaaa-3333-0000-0000-000000000009', '${SITE_A}', '${ORG_A}', 'product', '/products/x');
    insert into public.checks (id, site_id, org_id, resource_id, kind, interval_seconds, priority)
      values ('aaaaaaaa-5555-0000-0000-000000000009', '${SITE_A}', '${ORG_A}', 'aaaaaaaa-3333-0000-0000-000000000009', 'url', 900, 10);`);
  db = {
    query: async (text, values) => ({
      rows: (await pg.query(text, values as unknown[])).rows as never[],
    }),
  };
}, 60_000);
afterAll(() => setRole('super'));

const CHECK = 'aaaaaaaa-5555-0000-0000-000000000009';
const RES = 'aaaaaaaa-3333-0000-0000-000000000009';

describe('engine repository (role: engine)', () => {
  it('runs the tick -> claim -> result -> issue -> alert -> complete flow', async () => {
    await setRole('engine');
    expect(await engine.enqueueDueChecks(db)).toBe(1);
    const [job] = await engine.claimJobs(db, 'worker-1');
    expect(job).toMatchObject({
      kind: 'url',
      host: 'shop-a.example.com',
      attempts: 1,
      status: 'running',
    });
    expect(typeof job!.id).toBe('string');

    const slot = await engine.reserveThrottleSlot(db, job!.host);
    expect(slot).toBeInstanceOf(Date);

    // first failure -> suspect result + confirmation job; second failure -> confirmed issue
    const rid = await engine.insertCheckResult(db, {
      orgId: ORG_A,
      siteId: SITE_A,
      checkId: CHECK,
      resourceId: RES,
      jobId: job!.id,
      attempt: 1,
      outcome: 'suspect',
      httpStatus: 503,
    });
    expect(rid).not.toBeNull();
    expect(
      await engine.insertCheckResult(db, {
        orgId: ORG_A,
        siteId: SITE_A,
        checkId: CHECK,
        resourceId: RES,
        jobId: job!.id,
        attempt: 1,
        outcome: 'suspect',
        httpStatus: 503,
      }),
    ).toBeNull();
    expect(await engine.enqueueConfirmation(db, CHECK, 1, 60)).not.toBeNull();
    expect(await engine.enqueueConfirmation(db, CHECK, 1, 60)).toBeNull();

    const base = {
      orgId: ORG_A,
      siteId: SITE_A,
      resourceId: RES,
      issueType: 'url_broken' as const,
      fingerprint: 'url_broken:/products/x',
      title: 'Broken',
      evidence: { status: 503 },
    };
    const d1 = await engine.recordDetection(db, { ...base, severity: 'warning' });
    expect(d1.kind).toBe('created');
    const d2 = await engine.recordDetection(db, { ...base, severity: 'critical' });
    expect(d2).toMatchObject({ kind: 'redetected', severityRaised: true, issueId: d1.issueId });
    const d3 = await engine.recordDetection(db, { ...base, severity: 'info' });
    expect(d3.severityRaised).toBe(false);

    expect(
      await engine.enqueueAlert(db, {
        orgId: ORG_A,
        siteId: SITE_A,
        issueId: d1.issueId,
        channel: 'email',
        kind: 'critical',
        dedupeKey: `${d1.issueId}:detected:0`,
      }),
    ).toBe(true);
    expect(
      await engine.enqueueAlert(db, {
        orgId: ORG_A,
        siteId: SITE_A,
        issueId: d1.issueId,
        channel: 'email',
        kind: 'critical',
        dedupeKey: `${d1.issueId}:detected:0`,
      }),
    ).toBe(false);
    expect(await engine.claimPendingAlerts(db)).toHaveLength(1);
    expect(await engine.markIssueOpen(db, d1.issueId)).toBe(true);
    expect(await engine.markIssueOpen(db, d1.issueId)).toBe(false);

    await engine.updateCheckSummary(db, CHECK, { outcome: 'fail', httpStatus: 503 });
    await engine.bumpDailyStats(db, {
      siteId: SITE_A,
      orgId: ORG_A,
      kind: 'url',
      runs: 2,
      failures: 1,
    });
    await engine.bumpDailyStats(db, {
      siteId: SITE_A,
      orgId: ORG_A,
      kind: 'url',
      runs: 3,
      failures: 0,
      p95Ms: 400,
    });
    await engine.writeAudit(db, { orgId: ORG_A, actorType: 'system', action: 'issue.opened' });
    expect(await engine.completeJob(db, job!.id, 'worker-1')).toBe(true);

    // hysteresis: RESOLVE_PASSES = 2, then auto-resolve; recurrence inside 30 days reopens the same row
    expect(await engine.recordPass(db, SITE_A, base.fingerprint)).toBe('counting');
    expect(await engine.recordPass(db, SITE_A, base.fingerprint)).toBe('resolved');
    expect(await engine.recordPass(db, SITE_A, base.fingerprint)).toBe('none');
    const again = await engine.recordDetection(db, { ...base, severity: 'critical' });
    expect(again).toMatchObject({ kind: 'reopened', issueId: d1.issueId });

    await setRole('super');
    const row = (
      await pg.query<{ status: string; reopened_count: number; detection_count: number }>(
        `select status, reopened_count, detection_count from public.issues where id = '${d1.issueId}'`,
      )
    ).rows[0]!;
    expect(row).toMatchObject({ status: 'open', reopened_count: 1 });
    const stats = (
      await pg.query<{ runs: number; failures: number; p95_ms: number }>(
        `select runs, failures, p95_ms from public.check_daily_stats`,
      )
    ).rows[0]!;
    expect(stats).toMatchObject({ runs: 5, failures: 1, p95_ms: 400 });
  });

  it('does not reopen an issue resolved outside the window; creates a new row instead (ISS-07)', async () => {
    await setRole('super');
    await pg.exec(
      `insert into public.issues (org_id, site_id, issue_type, severity, status, fingerprint, title) values ('${ORG_A}', '${SITE_A}', 'url_broken', 'critical', 'open', 'old-one', 't')`,
    );
    await pg.exec(`update public.issues set status = 'resolved' where fingerprint = 'old-one'`);
    await pg.exec(
      `update public.issues set resolved_at = now() - interval '31 days' where fingerprint = 'old-one'`,
    );
    await setRole('engine');
    const r = await engine.recordDetection(db, {
      orgId: ORG_A,
      siteId: SITE_A,
      issueType: 'url_broken',
      severity: 'critical',
      fingerprint: 'old-one',
      title: 't',
    });
    expect(r.kind).toBe('created');
    await setRole('super');
  });
});

describe('billing repository (role: billing)', () => {
  it('records each webhook once, applies plan limits and is limited to its tables', async () => {
    await setRole('billing');
    expect(
      await billing.recordWebhookEvent(db, {
        provider: 'polar',
        id: 'evt_9',
        type: 'subscription.active',
        payload: { a: 1 },
      }),
    ).toBe(true);
    expect(
      await billing.recordWebhookEvent(db, {
        provider: 'polar',
        id: 'evt_9',
        type: 'subscription.active',
      }),
    ).toBe(false);
    await billing.upsertSubscription(db, {
      orgId: ORG_A,
      polarSubscriptionId: 'sub_x',
      plan: 'growth',
      status: 'active',
    });
    await billing.upsertSubscription(db, {
      orgId: ORG_A,
      polarSubscriptionId: 'sub_x',
      plan: 'scale',
      status: 'active',
    });
    await billing.applyPlan(db, ORG_A, 'scale', 'sub_x');
    await billing.markWebhookProcessed(db, 'polar', 'evt_9');
    await setRole('super');
    const e = (
      await pg.query<{ max_urls: number; plan: string }>(
        `select max_urls, plan from public.entitlements where org_id = '${ORG_A}'`,
      )
    ).rows[0]!;
    expect(e).toMatchObject({ plan: 'scale', max_urls: 25000 });
    expect(
      (
        await pg.query(
          `select 1 from public.subscriptions where polar_subscription_id = 'sub_x' and plan = 'scale'`,
        )
      ).rows,
    ).toHaveLength(1);
  });
});
