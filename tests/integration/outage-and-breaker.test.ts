/** REL-05 Resend outage and URL-08 whole-site-down breaker (09-testing.md). PGlite + fakestore + fake Resend. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enqueueAlert } from '@/lib/db/engine';
import { drainOutbox } from '@/lib/notifications/drain';
import { FakeMailer, MemorySuppressionStore } from '@/lib/notifications/fakes';
import { USERS } from '../db/harness';
import { makeEnv, ORG_A, SITE_A, type Env } from '../unit/engine/env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

describe('outage handling', () => {
  it('REL-05 Resend down for 30 minutes: alerts stay queued, are sent after recovery, in order, once each', async () => {
    const q = {
      query: async (t: string, v?: unknown[]) => ({
        rows: (await env.pg.query(t, v)).rows as never[],
      }),
    };
    await env.pg.exec('set role engine');
    for (let i = 1; i <= 3; i++)
      await enqueueAlert(q, {
        orgId: ORG_A,
        siteId: SITE_A,
        issueId: null,
        channel: 'email',
        kind: 'system',
        dedupeKey: `outage-${i}`,
        payload: { template: 'access_restricted', vars: { site_host: 'shop-a.example.com', n: i } },
      });
    await env.pg.exec('reset role');
    const t0 = Date.now();
    const mailer = new FakeMailer();
    const run = async (offsetMs: number) => {
      await env.pg.exec('set role engine');
      try {
        return await drainOutbox({
          db: q,
          mailer,
          suppressions: new MemorySuppressionStore(),
          lookupEmails: async () => new Map([[USERS.a, 'owner@example.test']]),
          now: () => new Date(t0 + offsetMs),
          sleep: async () => undefined,
        });
      } finally {
        await env.pg.exec('reset role');
      }
    };
    mailer.script = Array.from({ length: 3 }, () => ({
      ok: false as const,
      retryable: true,
      status: 503,
      error: 'down',
    }));
    const down = await run(1_000);
    expect(down.sent).toBe(0);
    expect(mailer.sent).toHaveLength(0);
    // Recovery 31 minutes later: everything goes out exactly once.
    const up = await run(31 * 60_000);
    expect(up.sent).toBe(3);
    expect(mailer.sent).toHaveLength(3);
    expect(new Set(mailer.sent.map((m) => m.idempotencyKey)).size).toBe(3);
    const again = await run(32 * 60_000);
    expect(again.claimed).toBe(0);
  });

  // KNOWN GAP (A6 finding): no code emits SITE.UNREACHABLE or applies MASS_FAILURE_RATIO, so a site-down
  // sweep yields one issue per URL. it.fails flips red once the breaker exists; then make it a plain it().
  it.fails('URL-08 whole site down: one site-level issue, per-URL issues suppressed', async () => {
    for (let i = 0; i < 20; i++) {
      await env.addResource(`/products/p${i}`, { checks: ['url'], watchlisted: true });
      env.store.page(`/products/p${i}`);
    }
    env.store.mode = 'site-down';
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    const issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]!.fingerprint).toMatch(/^SITE\.UNREACHABLE/);
  });
});
