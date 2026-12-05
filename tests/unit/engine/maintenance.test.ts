import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCanary, GLOBAL_BREAKER } from '@/lib/engine/canary';
import { claimDue, pingHeartbeat, runMaintenance } from '@/lib/engine/maintenance';
import { ORG_A, SITE_A, makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

describe('maintenance (tick housekeeping)', () => {
  it('REL-11 claimDue lets exactly one caller run a job per interval, and retrySoon reopens it', async () => {
    expect(await claimDue(env.deps.db, 'k', 3600)).toBe(true);
    expect(await claimDue(env.deps.db, 'k', 3600)).toBe(false);
    await env.pg.exec(
      `update public.system_flags set updated_at = now() - interval '2 hours' where key = 'k'`,
    );
    expect(await claimDue(env.deps.db, 'k', 3600)).toBe(true);
  });

  it('REL-11 prune runs hourly, reconciliation once a day and again an hour after a failure; heartbeat every tick', async () => {
    const pings: string[] = [];
    const fetchImpl = (async (u: URL) => {
      pings.push(String(u));
      return new Response('ok');
    }) as unknown as typeof fetch;
    let calls = 0;
    let result = { ok: true };
    const run = () =>
      runMaintenance({
        db: env.deps.db,
        reconcile: async () => {
          calls++;
          return result;
        },
        heartbeatUrl: 'https://hb.example.com/ping/abc',
        fetchImpl,
        elapsedMs: 100,
      });
    const first = await run();
    expect(first.pruned).toBeDefined();
    expect(first.heartbeat).toBe(true);
    expect(calls).toBe(1);
    const second = await run();
    expect(second.pruned).toBeUndefined();
    expect(calls).toBe(1);
    expect(pings).toHaveLength(2);
    // failure: due again in ~1 hour, not 23
    await env.pg.exec(
      `update public.system_flags set updated_at = now() - interval '24 hours' where key = 'billing.reconcile'`,
    );
    result = { ok: false };
    await run();
    expect(calls).toBe(2);
    await run();
    expect(calls).toBe(2); // not yet: retry is due one hour after the failure
    await env.pg.exec(
      `update public.system_flags set updated_at = now() - interval '23 hours' where key = 'billing.reconcile'`,
    );
    await run();
    expect(calls).toBe(3);
    const last = await env.q<{ value: { ok: boolean; at: string } }>(
      `select value from public.system_flags where key = 'billing.reconcile'`,
    );
    expect(last[0]!.value.ok).toBe(false);
  });

  it('REL-11 optional jobs are skipped when the tick has already used its budget; heartbeat still goes out', async () => {
    let calls = 0;
    const r = await runMaintenance({
      db: env.deps.db,
      reconcile: async () => {
        calls++;
        return { ok: true };
      },
      heartbeatUrl: 'https://hb.example.com/x',
      fetchImpl: (async () => new Response('ok')) as unknown as typeof fetch,
      elapsedMs: 45_000,
    });
    expect(calls).toBe(0);
    expect(r.heartbeat).toBe(true);
  });

  it('REL-11 heartbeat: https only, no URL means no ping, failures never throw', async () => {
    const ok = (async () => new Response('ok')) as unknown as typeof fetch;
    expect(await pingHeartbeat(undefined, ok)).toBe(false);
    expect(await pingHeartbeat('http://insecure.example.com', ok)).toBe(false);
    expect(await pingHeartbeat('not a url', ok)).toBe(false);
    expect(
      await pingHeartbeat('https://hb.example.com', (async () => {
        throw new Error('down');
      }) as unknown as typeof fetch),
    ).toBe(false);
  });
});

describe('cross-site outage breaker (URL-08 global)', () => {
  const seedSites = async (n: number, failing: number) => {
    for (let i = 0; i < n; i++) {
      const site = `cccccccc-2222-0000-0000-00000000000${i}`;
      await env.pg.exec(`
        insert into public.sites (id, org_id, domain, status) values ('${site}', '${ORG_A}', 'brk${i}.example.com', 'verified');
        insert into public.checks (site_id, org_id, kind, interval_seconds, last_run_at, last_outcome)
          values ('${site}', '${ORG_A}', 'url', 900, now(), '${i < failing ? 'fail' : 'ok'}');`);
    }
  };
  const control = (ok: boolean) => async () =>
    ok
      ? ({
          ok: true,
          status: 204,
          outcome: 'ok',
          url: '',
          headers: {},
          body: '',
          bytes: 0,
          hops: [],
        } as never)
      : ({ ok: false, reason: 'timeout', url: '', hops: [] } as never);

  it('REL-12 healthy network, few failing sites: confirmations proceed', async () => {
    await seedSites(6, 1);
    const canary = createCanary({
      db: env.deps.db,
      urls: ['https://control.example.com/'],
      fetch: control(true),
    });
    expect(await canary()).toBe(true);
  });

  it('REL-12 control probes all failing means our network is suspect', async () => {
    const canary = createCanary({
      db: env.deps.db,
      urls: ['https://control.example.com/'],
      fetch: control(false),
    });
    expect(await canary()).toBe(false);
  });

  it('REL-12 most sites failing at once trips the breaker, holds it for 10 minutes and reports unaffected after expiry', async () => {
    await seedSites(6, 5);
    let t = Date.now();
    const canary = createCanary({
      db: env.deps.db,
      urls: ['https://control.example.com/'],
      fetch: control(true),
      now: () => new Date(t),
    });
    expect(await canary()).toBe(false);
    const flag = await env.q<{ value: { until: string; sites: number; failing: number } }>(
      `select value from public.system_flags where key = 'breaker.global'`,
    );
    expect(flag[0]!.value).toMatchObject({ sites: 6, failing: 5 });
    // sites recover, but the hold keeps confirmations paused until it expires
    await env.pg.exec(`update public.checks set last_outcome = 'ok'`);
    t += GLOBAL_BREAKER.cacheMs + 1000;
    expect(await canary()).toBe(false);
    t += (GLOBAL_BREAKER.holdMin + 1) * 60_000;
    expect(await canary()).toBe(true);
    expect(SITE_A).toBeTruthy();
  });

  it('REL-12 a database error in the breaker never suppresses alerts', async () => {
    const canary = createCanary({
      db: {
        query: async () => {
          throw new Error('db');
        },
      },
      urls: [],
    });
    expect(await canary()).toBe(true);
  });
});

describe('canary configuration', () => {
  it('REL-12 control URLs come from CANARY_URLS (https only), off disables, default otherwise', async () => {
    const { controlUrlsFromEnv, DEFAULT_CONTROL_URLS, globalOutageTripped } =
      await import('@/lib/engine/canary');
    expect(controlUrlsFromEnv({})).toEqual(DEFAULT_CONTROL_URLS);
    expect(controlUrlsFromEnv({ CANARY_URLS: 'off' })).toEqual([]);
    expect(controlUrlsFromEnv({ CANARY_URLS: 'http://a.test, https://b.test/x' })).toEqual([
      'https://b.test/x',
    ]);
    expect(controlUrlsFromEnv({ CANARY_URLS: 'http://a.test' })).toEqual(DEFAULT_CONTROL_URLS);
    const fresh = await makeEnv();
    expect(await globalOutageTripped(fresh.deps.db, new Date())).toMatchObject({
      tripped: false,
      sites: 0,
    });
    await fresh.pg.close();
  });
});
