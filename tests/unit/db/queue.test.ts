/** Scheduler and queue SQL: SCH-01/02/03/05/06 (data layer), lease reclaim, retry/dead, throttle, kill switch. */
import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ORG_A,
  ORG_B,
  SITE_A,
  SITE_B,
  USERS,
  asRole,
  createDb,
  errorOf,
  seedTwoTenants,
} from '../../db/harness';

let db: PGlite;
const q = async <T extends Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;

async function addResources(
  site: string,
  org: string,
  n: number,
  opts: { prefix?: string; kind?: string; interval?: number; priority?: number } = {},
) {
  const p = opts.prefix ?? 'p';
  await db.exec(`
    insert into public.resources (site_id, org_id, kind, url_path)
      select '${site}', '${org}', 'product', '/products/${p}-' || g from generate_series(1, ${n}) g;
    insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds, priority)
      select r.site_id, r.org_id, r.id, '${opts.kind ?? 'url'}', ${opts.interval ?? 900}, ${opts.priority ?? 100}
      from public.resources r where r.site_id = '${site}' and r.url_path like '/products/${p}-%';
  `);
}

beforeEach(async () => {
  db = await createDb();
  await seedTwoTenants(db);
}, 60_000);

describe('SCH-01 / SCH-02 enqueue_due_checks', () => {
  it('enqueues only due checks, never twice in one window, then advances next_due_at with jitter', async () => {
    await addResources(SITE_A, ORG_A, 3);
    await db.exec(
      `update public.checks set next_due_at = now() + interval '5 minutes' where id = (select id from public.checks limit 1)`,
    );
    const n1 = (
      await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`)
    ).rows[0]!.n;
    expect(n1).toBe(2);
    const n2 = (
      await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`)
    ).rows[0]!.n;
    expect(n2).toBe(0); // second cron fire in the same minute: nothing due
    // force the same check due again inside the same dedupe window: unique key blocks a duplicate job
    await db.exec(`update public.checks set next_due_at = now()`);
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    const jobs = await q<{ n: number }>(`select count(*)::int as n from public.jobs`);
    expect(jobs[0]!.n).toBe(3); // 2 + the one that was not due before; the other two deduped
    const adv = await q<{ ok: boolean }>(
      `select bool_and(next_due_at > now() + interval '899 seconds' and next_due_at < now() + interval '991 seconds') as ok from public.checks`,
    );
    expect(adv[0]!.ok).toBe(true);
  });

  it('SCH-05 skips paused or unverified sites and restricted or missing entitlements', async () => {
    await addResources(SITE_A, ORG_A, 2, { prefix: 'a' });
    await addResources(SITE_B, ORG_B, 2, { prefix: 'b' });
    await db.exec(`update public.sites set status = 'paused' where id = '${SITE_A}'`);
    expect(
      (await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`))
        .rows[0]!.n,
    ).toBe(2);
    await db.exec(
      `update public.sites set status = 'verified' where id = '${SITE_A}'; update public.entitlements set state = 'restricted' where org_id = '${ORG_A}'`,
    );
    await db.exec(`update public.checks set next_due_at = now(); delete from public.jobs`);
    expect(
      (await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`))
        .rows[0]!.n,
    ).toBe(2);
    await db.exec(
      `delete from public.entitlements where org_id = '${ORG_A}'; delete from public.jobs; update public.checks set next_due_at = now()`,
    );
    const jobs = (
      await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`)
    ).rows[0]!.n;
    expect(jobs).toBe(2); // only Org B
  });

  it('SCH-06 plan cap: watchlist first, rest flagged not monitored and never enqueued', async () => {
    await db.exec(`update public.entitlements set max_urls = 5 where org_id = '${ORG_A}'`);
    await addResources(SITE_A, ORG_A, 8);
    await db.exec(
      `update public.resources set is_watchlisted = true where url_path = '/products/p-8'`,
    );
    const changed = (
      await asRole<{ n: number }>(db, 'engine', `select app.apply_url_cap('${SITE_A}') as n`)
    ).rows[0]!.n;
    expect(changed).toBe(3);
    const mon = await q<{ n: number }>(
      `select count(*)::int as n from public.resources where monitored`,
    );
    expect(mon[0]!.n).toBe(5);
    expect(
      (
        await q<{ monitored: boolean }>(
          `select monitored from public.resources where url_path = '/products/p-8'`,
        )
      )[0]!.monitored,
    ).toBe(true);
    expect(
      (await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`))
        .rows[0]!.n,
    ).toBe(5);
  });

  it('kill switch stops enqueue and claim', async () => {
    await addResources(SITE_A, ORG_A, 2);
    await asRole(
      db,
      'engine',
      `update public.system_flags set value = 'false' where key = 'monitoring.enabled'`,
    );
    expect(
      (await asRole<{ n: number }>(db, 'engine', `select public.enqueue_due_checks() as n`))
        .rows[0]!.n,
    ).toBe(0);
    await asRole(
      db,
      'engine',
      `update public.system_flags set value = 'true' where key = 'monitoring.enabled'`,
    );
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    await asRole(
      db,
      'engine',
      `update public.system_flags set value = 'false' where key = 'monitoring.enabled'`,
    );
    expect(
      (await asRole(db, 'engine', `select * from public.claim_jobs(10, 'w1')`)).rows,
    ).toHaveLength(0);
  });
});

describe('claim_jobs', () => {
  it('SCH-03 runs watchlist/priority first and honours the per-site cap of 2', async () => {
    await addResources(SITE_A, ORG_A, 6, { prefix: 'low', priority: 100 });
    await addResources(SITE_A, ORG_A, 2, { prefix: 'wl', priority: 10 });
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    const got = (
      await asRole<{ priority: number; site_id: string }>(
        db,
        'engine',
        `select * from public.claim_jobs(25, 'w1')`,
      )
    ).rows;
    expect(got).toHaveLength(2);
    expect(got.map((g) => g.priority)).toEqual([10, 10]);
    // cap is held across workers: a second worker gets nothing for the same site until a lease ends
    expect(
      (await asRole(db, 'engine', `select * from public.claim_jobs(25, 'w2')`)).rows,
    ).toHaveLength(0);
    const first = (
      await q<{ id: number }>(
        `select id from public.jobs where status = 'running' order by id limit 1`,
      )
    )[0]!.id;
    expect(
      (
        await asRole<{ c: boolean }>(
          db,
          'engine',
          `select public.complete_job(${first}, 'w1') as c`,
        )
      ).rows[0]!.c,
    ).toBe(true);
    expect(
      (await asRole(db, 'engine', `select * from public.claim_jobs(25, 'w2')`)).rows,
    ).toHaveLength(1);
  });

  it('spreads across sites, each capped independently, and never claims jobs of paused sites', async () => {
    await addResources(SITE_A, ORG_A, 5, { prefix: 'a' });
    await addResources(SITE_B, ORG_B, 5, { prefix: 'b' });
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    await db.exec(`update public.sites set max_concurrency = 1 where id = '${SITE_B}'`);
    const got = (
      await asRole<{ site_id: string }>(db, 'engine', `select * from public.claim_jobs(25, 'w1')`)
    ).rows;
    expect(got.filter((g) => g.site_id === SITE_A)).toHaveLength(2);
    expect(got.filter((g) => g.site_id === SITE_B)).toHaveLength(1);
    await db.exec(
      `update public.jobs set status = 'queued', locked_by = null, locked_until = null; update public.sites set status = 'paused' where id = '${SITE_A}'`,
    );
    const again = (
      await asRole<{ site_id: string }>(db, 'engine', `select * from public.claim_jobs(25, 'w1')`)
    ).rows;
    expect(again.every((g) => g.site_id === SITE_B)).toBe(true);
  });

  it('REL-02 expired leases are reclaimed; a job that used all attempts goes dead', async () => {
    await addResources(SITE_A, ORG_A, 1);
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    await asRole(db, 'engine', `select * from public.claim_jobs(1, 'w1')`);
    await db.exec(`update public.jobs set locked_until = now() - interval '1 second'`);
    const re = (
      await asRole<{ attempts: number; locked_by: string }>(
        db,
        'engine',
        `select * from public.claim_jobs(1, 'w2')`,
      )
    ).rows;
    expect(re[0]).toMatchObject({ attempts: 2, locked_by: 'w2' });
    await db.exec(
      `update public.jobs set locked_until = now() - interval '1 second', attempts = max_attempts`,
    );
    expect(
      (await asRole(db, 'engine', `select * from public.claim_jobs(1, 'w3')`)).rows,
    ).toHaveLength(0);
    expect((await q<{ status: string }>(`select status from public.jobs`))[0]!.status).toBe('dead');
  });

  it('REL-03 failures back off 30 s, 2 min, 10 min, then dead; only the lease holder may complete', async () => {
    await addResources(SITE_A, ORG_A, 1);
    await asRole(db, 'engine', `select public.enqueue_due_checks()`);
    const waits: number[] = [];
    let last = '';
    for (let i = 1; i <= 4; i++) {
      await db.exec(`update public.jobs set run_after = now() where status = 'queued'`);
      const [job] = (
        await asRole<{ id: number }>(db, 'engine', `select * from public.claim_jobs(1, 'w1')`)
      ).rows;
      expect(job).toBeDefined();
      if (i === 1) {
        expect(
          (
            await asRole<{ c: boolean }>(
              db,
              'engine',
              `select public.complete_job(${job!.id}, 'intruder') as c`,
            )
          ).rows[0]!.c,
        ).toBe(false);
      }
      last = (
        await asRole<{ s: string }>(
          db,
          'engine',
          `select public.fail_job(${job!.id}, 'w1', 'boom') as s`,
        )
      ).rows[0]!.s;
      const w = await q<{ s: number }>(
        `select extract(epoch from run_after - now())::float as s from public.jobs`,
      );
      waits.push(Math.round(w[0]!.s / 10) * 10);
    }
    expect(waits.slice(0, 3)).toEqual([30, 120, 600]);
    expect(last).toBe('dead');
  });

  it('enqueue_confirmation is idempotent per (check, attempt) and delayed', async () => {
    await addResources(SITE_A, ORG_A, 1);
    const id = (await q<{ id: string }>(`select id from public.checks`))[0]!.id;
    const a = await asRole<{ j: number | null }>(
      db,
      'engine',
      `select public.enqueue_confirmation('${id}', 1, 60) as j`,
    );
    const b = await asRole<{ j: number | null }>(
      db,
      'engine',
      `select public.enqueue_confirmation('${id}', 1, 60) as j`,
    );
    expect(a.rows[0]!.j).not.toBeNull();
    expect(b.rows[0]!.j).toBeNull();
    expect(
      (await asRole(db, 'engine', `select * from public.claim_jobs(5, 'w')`)).rows,
    ).toHaveLength(0); // not yet runnable
  });

  it('is not callable by end users', async () => {
    const { asUser } = await import('../../db/harness');
    expect(
      await errorOf(() => asUser(db, USERS.a, `select * from public.claim_jobs(1, 'x')`)),
    ).toMatch(/permission denied/);
    expect(await errorOf(() => asUser(db, USERS.a, `select public.enqueue_due_checks()`))).toMatch(
      /permission denied/,
    );
  });
});

describe('politeness slots', () => {
  it('spaces slots 250 ms apart, doubles on penalty (cap 4 s) and recovers after 10 healthy responses', async () => {
    const slot = async () =>
      (
        await asRole<{ t: string }>(
          db,
          'engine',
          `select extract(epoch from public.reserve_throttle_slot('shop.example.com', 250))::float8 as t`,
        )
      ).rows[0]!.t as unknown as number;
    const t1 = await slot();
    const t2 = await slot();
    const t3 = await slot();
    expect(Math.round((t2 - t1) * 1000)).toBe(250);
    expect(Math.round((t3 - t2) * 1000)).toBe(250);
    await asRole(db, 'engine', `select public.penalize_host('shop.example.com', 1)`);
    await db.exec(`update public.site_throttle set next_allowed_at = now()`);
    const p1 = await slot();
    const p2 = await slot();
    expect(Math.round((p2 - p1) * 1000)).toBe(500);
    for (let i = 0; i < 4; i++)
      await asRole(db, 'engine', `select public.penalize_host('shop.example.com', 1)`);
    expect(
      (await q<{ penalty: number }>(`select penalty from public.site_throttle`))[0]!.penalty,
    ).toBe(4);
    for (let i = 0; i < 10; i++)
      await asRole(db, 'engine', `select public.record_healthy('shop.example.com')`);
    expect(
      (await q<{ penalty: number }>(`select penalty from public.site_throttle`))[0]!.penalty,
    ).toBe(3);
  });
});
