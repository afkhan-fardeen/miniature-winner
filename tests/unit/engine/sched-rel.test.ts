import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineDb } from '@/lib/db';
import { backoffDelaySeconds } from '@/lib/engine/backoff';
import { PLAN_CAPS, selectMonitored } from '@/lib/engine/limits';
import {
  checksForResource,
  jitterSeconds,
  PRIORITY,
  shedPriorities,
  sitemapCheck,
  workersFor,
} from '@/lib/engine/schedule';
import { processJob } from '@/lib/engine/process';
import { runTick } from '@/lib/engine/tick';
import { runWorker } from '@/lib/engine/worker';
import { SITE_A, makeEnv, type Env } from './env';

describe('Scheduling (pure)', () => {
  it('SCH-03 tiers: watchlist and homepage are P0, sweeps P3, images P2, sitemap P1', () => {
    const w = checksForResource({ kind: 'product', watchlisted: true, important: true });
    expect(
      w
        .filter((c) => c.kind !== 'img')
        .every((c) => c.priority === PRIORITY.P0 && c.intervalSeconds === 900),
    ).toBe(true);
    expect(w.find((c) => c.kind === 'img')).toMatchObject({
      intervalSeconds: 6 * 3600,
      priority: PRIORITY.P2,
    });
    const o = checksForResource({ kind: 'product', watchlisted: false, important: false });
    expect(o.find((c) => c.kind === 'url')).toMatchObject({
      tier: 'T2',
      intervalSeconds: 86_400,
      priority: PRIORITY.P3,
    });
    expect(o.find((c) => c.kind === 'img')!.intervalSeconds).toBe(86_400);
    expect(sitemapCheck('starter').intervalSeconds).toBe(3600);
    expect(sitemapCheck('growth').intervalSeconds).toBe(900);
    expect(PRIORITY.confirmation).toBeLessThan(PRIORITY.P0);
  });

  it('SCH-06 plan cap: 700 resources on Starter schedules watchlist, homepage, nav, pinned, then newest lastmod', () => {
    const rs = Array.from({ length: 700 }, (_, i) => ({
      id: `r${i}`,
      path: `/products/p${i}`,
      watchlisted: i < 25,
      lastmod: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
    }));
    rs.push({ id: 'home', path: '/', watchlisted: false, lastmod: '2000-01-01' });
    const sel = selectMonitored(rs, PLAN_CAPS.starter.urls);
    expect(sel.monitored).toHaveLength(500);
    expect(sel.overLimit).toHaveLength(201);
    expect(sel.monitored.slice(0, 25).every((id) => Number(id.slice(1)) < 25)).toBe(true);
    expect(sel.monitored[25]).toBe('home');
  });

  it('SCH-07 jitter: 200 resources on a 15-minute interval spread over the window, no minute over 2x the mean', () => {
    const buckets = new Array<number>(15).fill(0);
    for (let i = 0; i < 200; i++) buckets[Math.floor(jitterSeconds(`res-${i}`, 900) / 60)]!++;
    const mean = 200 / 15;
    expect(Math.max(...buckets)).toBeLessThanOrEqual(2 * mean);
    expect(buckets.filter((b) => b > 0).length).toBeGreaterThanOrEqual(13);
    expect(jitterSeconds('same', 900)).toBe(jitterSeconds('same', 900)); // stable per resource
  });

  it('REL-09 backpressure: shed P3 first, then P2, then P1; P0 and confirmations never', () => {
    expect(shedPriorities(100, 1000)).toEqual([]);
    expect(shedPriorities(1500, 1000)).toEqual([PRIORITY.P3]);
    expect(shedPriorities(3000, 1000)).toEqual([PRIORITY.P3, PRIORITY.P2]);
    const all = shedPriorities(10_000, 1000);
    expect(all).not.toContain(PRIORITY.P0);
    expect(all).not.toContain(PRIORITY.confirmation);
    expect(workersFor(0)).toBe(0);
    expect(workersFor(401)).toBe(2);
    expect(workersFor(100_000)).toBe(10);
  });

  it('REL-03b backoff: exponential with full jitter, capped', () => {
    expect(backoffDelaySeconds(0, 15, 600, () => 0.999)).toBeLessThan(15);
    expect(backoffDelaySeconds(10, 15, 600, () => 0.999)).toBeLessThan(600);
    expect(backoffDelaySeconds(3, 15, 600, () => 0)).toBe(0);
  });
});

describe('Scheduler, worker and reliability (integration)', () => {
  let env: Env;
  beforeEach(async () => {
    env = await makeEnv({ REQUEST_SPACING_MS: 250 });
  }, 60_000);
  afterEach(async () => env.pg.close());

  const urlCheck = async (path: string, watchlisted = false) =>
    (await env.addResource(path, { watchlisted })).checks.url!;
  const results = (checkId: string) =>
    env.q(`select 1 from public.check_results where check_id = '${checkId}'`);

  it('SCH-02 double cron fire: the second tick enqueues nothing; heartbeat is written', async () => {
    await urlCheck('/products/a');
    await env.due();
    const a = await runTick(env.deps);
    const b = await runTick(env.deps);
    expect(a.enqueued).toBe(1);
    expect(b.enqueued).toBe(0);
    const hb = await env.q(`select 1 from public.system_flags where key = 'tick.heartbeat'`);
    expect(hb).toHaveLength(1);
    expect(await env.q(`select 1 from public.jobs`)).toHaveLength(1);
  });

  it('SCH-02b overlapping tick (advisory lock held elsewhere) does nothing', async () => {
    const db = {
      ...env.deps.db,
      transaction: <T>(fn: Parameters<typeof env.deps.db.transaction>[0]) =>
        env.deps.db.transaction((tx) =>
          fn({
            query: async (t: string, v?: unknown[]) =>
              t.includes('pg_try_advisory_xact_lock')
                ? { rows: [{ ok: false }] as never[] }
                : tx.query(t, v),
          }),
        ) as Promise<T>,
    };
    const t = await runTick({ ...env.deps, db });
    expect(t.skipped).toBe('lock_held');
  });

  it('SCH-02c tick runs the outbox drain hook, survives its failure, and spawns workers from queue depth', async () => {
    await urlCheck('/products/a');
    await env.due();
    const spawned: number[] = [];
    let drained = 0;
    const ok = await runTick(env.deps, {
      drain: { drain: async () => (drained++, { sent: 3, failed: 0 }) },
      spawn: (n) => void spawned.push(n),
    });
    expect(drained).toBe(1);
    expect(ok.drain).toEqual({ sent: 3, failed: 0 });
    expect(spawned).toEqual([1]);
    const bad = await runTick(env.deps, {
      drain: {
        drain: async () => {
          throw new Error('resend down');
        },
      },
    });
    expect(bad.drain).toEqual({ error: 'resend down' });
  });

  it('SCH-04 politeness: 8 jobs on one site never exceed 2 in flight, reserved request slots are at least 250 ms apart, UA is correct', async () => {
    for (let i = 0; i < 8; i++) {
      await urlCheck(`/products/p${i}`);
      env.store.page(`/products/p${i}`);
    }
    // Deterministic under load: instead of waiting in real time (timer jitter shrinks observed gaps on a busy
    // machine), capture the start slot each job was told to wait for. Spacing is the engine's promise; wall-clock
    // timer accuracy is not.
    const slots: number[] = [];
    env.deps.sleep = async (ms) => void slots.push(Date.now() + ms);
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    await runWorker(env.deps, { workerId: 'w', parallel: 2 });
    const reqs = env.store.requests({ method: 'GET', path: /^\/products\// });
    expect(reqs).toHaveLength(8);
    expect(env.store.maxInflight()).toBeLessThanOrEqual(2);
    const sorted = [...slots].sort((a, b) => a - b);
    expect(sorted.length).toBeGreaterThanOrEqual(6); // all but the first job had to wait for a slot
    const gaps = sorted.slice(1).map((t, i) => t - sorted[i]!);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(245); // 250 ms spacing, 5 ms clock-sampling slack
    expect(
      reqs.every(
        (r) => r.headers['user-agent'] === 'KlyrooWatch/1.0 (+https://watch.useklyroo.com/bot)',
      ),
    ).toBe(true);
  }, 30_000);

  it('SCH-05 paused site: a job already queued is skipped without fetching', async () => {
    await urlCheck('/products/a');
    env.store.page('/products/a');
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    await env.pg.exec(`update public.sites set status = 'paused' where id = '${SITE_A}'`);
    await env.drain();
    expect(env.store.requests({ path: '/products/a' })).toHaveLength(0);
  });

  it('SCH-08 a sweep is thousands of small jobs: stopping mid-way and resuming checks every URL exactly once', async () => {
    for (let i = 0; i < 6; i++) {
      await urlCheck(`/products/s${i}`);
      env.store.page(`/products/s${i}`);
    }
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    let t = 0;
    const fetchBump = env.deps.fetch;
    env.deps.now = () => new Date(t);
    env.deps.fetch = async (...a) => {
      t += 100_000; // each fetch burns the time budget
      return (fetchBump ?? (await import('@/lib/fetcher')).safeFetch)(...a);
    };
    const first = await runWorker(env.deps, {
      workerId: 'a',
      batch: 2,
      parallel: 1,
      stopClaimingMs: 150_000,
    });
    expect(first.stoppedBy).toBe('budget');
    expect(first.done).toBeGreaterThan(0);
    expect(first.done).toBeLessThan(6);
    env.deps.now = () => new Date();
    env.deps.fetch = fetchBump as never;
    await runWorker(env.deps, { workerId: 'b' });
    for (let i = 0; i < 6; i++)
      expect(env.store.requests({ method: 'GET', path: `/products/s${i}` })).toHaveLength(1);
    expect(await env.q(`select 1 from public.jobs where status <> 'done'`)).toHaveLength(0);
  });

  it('REL-01 duplicate delivery: the same job processed twice writes one result and one check update', async () => {
    const c = await urlCheck('/products/d', true);
    env.store.status('/products/d', 404);
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    const [job] = await engineDb.claimJobs(env.deps.db, 'w1');
    const [a, b] = [await processJob(env.deps, job!, 'w1'), await processJob(env.deps, job!, 'w1')];
    expect(a.status).toBe('done');
    expect(b).toMatchObject({ status: 'skipped', reason: 'lease_lost' });
    expect(await results(c)).toHaveLength(1);
    const row = await env.q<{ consecutive_failures: number }>(
      `select consecutive_failures::int as consecutive_failures from public.checks where id = '${c}'`,
    );
    expect(row[0]!.consecutive_failures).toBe(1);
  });

  it('REL-02 worker killed mid-sweep: expired leases are reclaimed, every check ends with exactly one result', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(await urlCheck(`/products/k${i}`, true));
      env.store.status(`/products/k${i}`, 404);
    }
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    const claimed = await engineDb.claimJobs(env.deps.db, 'dead-worker', 5);
    expect(claimed).toHaveLength(2); // per-site cap of 2; the worker dies before processing either
    await env.pg.exec(
      `update public.jobs set locked_until = now() - interval '1 second' where status = 'running'`,
    );
    await env.drain();
    for (const id of ids) expect(await results(id)).toHaveLength(1);
  });

  it('REL-03 poison job: retries with backoff, dead-letters after max attempts, others unaffected, operator hook fires', async () => {
    const bad = await urlCheck('/products/bad');
    const good = await urlCheck('/products/good');
    env.store.page('/products/good');
    const real = (await import('@/lib/fetcher')).safeFetch;
    env.deps.fetch = async (u, c, o) => {
      if (u.includes('/products/bad')) throw new Error('boom');
      return real(u, c, o);
    };
    const dead: string[] = [];
    env.deps.onDead = (j, e) => void dead.push(`${j.id}:${e}`);
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    await env.drain({ pull: true, rounds: 8 });
    const jobs = await env.q<{ status: string; attempts: number; check_id: string }>(
      `select status::text as status, attempts::int as attempts, check_id::text as check_id from public.jobs`,
    );
    expect(jobs.find((j) => j.check_id === bad)).toMatchObject({ status: 'dead', attempts: 4 });
    expect(jobs.find((j) => j.check_id === good)!.status).toBe('done');
    expect(dead).toHaveLength(1);
    expect(await env.q(`select 1 from public.audit_log where action = 'job.dead'`)).toHaveLength(1);
  });

  it('REL-04 write failure: result and issue changes are atomic; the retry produces exactly one issue', async () => {
    const c = await urlCheck('/products/x', true);
    env.store.status('/products/x', 404);
    await env.due();
    await env.sweep();
    let failures = 1;
    const base = env.deps.db;
    const flaky = {
      ...base,
      transaction: <T>(fn: Parameters<typeof base.transaction>[0]) =>
        base.transaction((tx) =>
          fn({
            query: async (t: string, v?: unknown[]) => {
              if (failures > 0 && t.includes('insert into public.alerts_outbox')) {
                failures--;
                throw new Error('db timeout');
              }
              return tx.query(t, v);
            },
          }),
        ) as Promise<T>,
    };
    env.deps.db = flaky;
    await env.drain({ pull: true, rounds: 1 });
    expect(await env.issues()).toHaveLength(0); // rolled back with the result row
    expect(await env.q(`select 1 from public.check_results where outcome = 'fail'`)).toHaveLength(
      0,
    );
    const j = await env.q<{ status: string }>(
      `select status::text as status from public.jobs where dedupe_key like '%confirm%'`,
    );
    expect(j[0]!.status).toBe('queued');
    await env.drain({ pull: true });
    expect(await env.issues()).toHaveLength(1);
    void c;
  });

  it('REL-06 scheduler outage: after 10 missed minutes the next tick enqueues one job per check, not a burst', async () => {
    for (let i = 0; i < 3; i++) await urlCheck(`/products/m${i}`);
    await env.pg.exec(`update public.checks set next_due_at = now() - interval '10 minutes'`);
    const t = await runTick(env.deps);
    expect(t.enqueued).toBe(3);
    await runTick(env.deps);
    expect(await env.q(`select 1 from public.jobs`)).toHaveLength(3);
    const due = await env.q<{ ok: boolean }>(
      `select bool_and(next_due_at > now()) as ok from public.checks`,
    );
    expect(due[0]!.ok).toBe(true);
  });

  it('REL-11 clock skew: a slot reserved far in the future is capped so a skewed worker never sleeps unboundedly', async () => {
    await engineDb.penalizeHost(env.deps.db, 'shop-a.example.com', 3600);
    await urlCheck('/products/z');
    env.store.page('/products/z');
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    await runWorker(env.deps, { workerId: 'w' });
    expect(Math.max(...env.sleeps)).toBeLessThanOrEqual(60_000);
  });
});
