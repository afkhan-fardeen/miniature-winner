import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineDb } from '@/lib/db';
import { subjectPath } from '@/lib/engine/fingerprint';
import { makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv({ TIMEOUT_PAGE_S: 0.2 });
}, 60_000);
afterEach(async () => env.pg.close());

async function watch(path: string, o: { watchlisted?: boolean } = { watchlisted: true }) {
  const r = await env.addResource(path, { watchlisted: o.watchlisted ?? false });
  return r.checks.url!;
}
const check = (id: string) =>
  env
    .q<{ last_outcome: string; consecutive_failures: number }>(
      `select last_outcome, consecutive_failures from public.checks where id = '${id}'`,
    )
    .then((r) => r[0]!);

describe('URL checks', () => {
  it('URL-01 healthy product: ok, no issue, summary updated', async () => {
    const c = await watch('/products/a');
    env.store.page('/products/a');
    await env.due();
    await env.sweep();
    expect((await check(c)).last_outcome).toBe('ok');
    expect(await env.issues()).toHaveLength(0);
    const r = await env.q<{ response_ms: number | null }>(
      `select response_ms from public.check_results where check_id = '${c}'`,
    );
    expect(r).toHaveLength(1); // first pass is stored once
    expect(r[0]!.response_ms).not.toBeNull();
  });

  it('URL-02 persistent 404 on a watchlist product: Critical only after confirmation, 2 failed checks', async () => {
    const c = await watch('/products/gone');
    env.store.status('/products/gone', 404);
    await env.due();
    await env.sweep();
    expect(await env.issues()).toHaveLength(0); // first attempt is only suspect
    expect((await check(c)).last_outcome).toBe('suspect');
    await env.drain({ pull: true });
    const issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'critical',
      fingerprint: 'URL.404|/products/gone',
    });
    expect((await check(c)).consecutive_failures).toBe(2);
    expect((await env.alerts()).filter((a) => a.channel === 'email')).toHaveLength(1);
  });

  it('URL-03 404 on a non-watchlist product is a Warning', async () => {
    await watch('/products/plain', { watchlisted: false });
    env.store.status('/products/plain', 404);
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    expect((await env.issues())[0]).toMatchObject({ severity: 'warning' });
  });

  it('URL-04 single transient error: confirmation passes, no issue, stored as transient', async () => {
    const c = await watch('/products/t');
    env.store.set('/products/t', [
      { error: 'ECONNREFUSED' },
      { status: 200, body: '<title>ok</title>' },
    ]);
    await env.due();
    await env.sweep();
    expect((await check(c)).last_outcome).toBe('suspect');
    await env.drain({ pull: true });
    expect(await env.issues()).toHaveLength(0);
    expect((await check(c)).last_outcome).toBe('ok');
    const rows = await env.q<{ outcome: string }>(
      `select outcome from public.check_results where check_id = '${c}' order by id`,
    );
    expect(rows.map((r) => r.outcome)).toEqual(['suspect', 'ok']);
  });

  it('URL-05 flapping 5xx (503, 200, 503, 200): never an issue; flap recorded', async () => {
    const c = await watch('/products/f');
    env.store.set('/products/f', [
      { status: 503 },
      { status: 200, body: '<title>ok</title>' },
      { status: 503 },
      { status: 200, body: '<title>ok</title>' },
    ]);
    for (let i = 0; i < 2; i++) {
      await env.due();
      await env.sweep();
      await env.drain({ pull: true });
    }
    expect(await env.issues()).toHaveLength(0);
    const flaps = await env.q(
      `select 1 from public.check_results where check_id = '${c}' and observed->>'flap' = 'true'`,
    );
    expect(flaps.length).toBeGreaterThanOrEqual(2);
  });

  it('URL-06 persistent 5xx on a watchlist product: Critical after 3 attempts with status 503', async () => {
    const c = await watch('/products/s');
    env.store.status('/products/s', 503);
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    const issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'critical', fingerprint: 'URL.5XX|/products/s' });
    expect(issues[0]!.evidence).toMatchObject({ detail: { status: 503 } });
    expect((await check(c)).consecutive_failures).toBe(3); // transient Critical needs 3 attempts
  });

  it('URL-07 429 with Retry-After: not a failure, host penalised, no issue', async () => {
    const c = await watch('/products/r');
    env.store.set('/products/r', { status: 429, headers: { 'retry-after': '2' } });
    await env.due();
    await env.sweep();
    expect(await env.issues()).toHaveLength(0);
    expect((await check(c)).consecutive_failures).toBe(0);
    const slot = await engineDb.reserveThrottleSlot(env.deps.db, 'shop-a.example.com');
    expect(slot.getTime() - Date.now()).toBeGreaterThan(1000); // next request waits for Retry-After
    const t = await env.q<{ penalty: number }>(
      `select penalty::int as penalty from public.site_throttle where host = 'shop-a.example.com'`,
    );
    expect(t[0]!.penalty).toBeGreaterThanOrEqual(1); // spacing is doubled
  });

  it('URL-09 egress canary fails: nothing is confirmed, no issue', async () => {
    await watch('/products/c');
    env.store.status('/products/c', 404);
    env.deps.canary = async () => false;
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    expect(await env.issues()).toHaveLength(0);
    const r = await env.q(`select 1 from public.check_results where error_code = 'canary_failed'`);
    expect(r.length).toBeGreaterThan(0);
  });

  it('URL-10 normalisation: tracking params, variant and fragment collapse to one key; locale prefix stays distinct', () => {
    const base = subjectPath('https://Shop-A.example.com/products/x');
    expect(subjectPath('https://shop-a.example.com/products/x?utm_source=a')).toBe(base);
    expect(subjectPath('/products/x?variant=123')).toBe(base);
    expect(subjectPath('/products/x#reviews')).toBe(base);
    expect(subjectPath('/en-ae/products/x')).not.toBe(base);
  });

  it('URL-11 recovery: two consecutive passes (10 min apart) auto-resolve; row retained', async () => {
    const c = await watch('/products/rec');
    env.store.status('/products/rec', 404);
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    expect((await env.issues())[0]!.status).toBe('new');
    env.store.page('/products/rec');
    await env.due();
    await env.sweep();
    let i = (await env.issues())[0]!;
    expect(i.status).toBe('open'); // one pass counted (New is opened first)
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await env.due();
    await env.sweep();
    i = (await env.issues())[0]!;
    expect(i.status).toBe('resolved');
    const row = await env.q<{ resolved_at: Date | null; resolved_by: string | null }>(
      `select resolved_at, resolved_by::text as resolved_by from public.issues`,
    );
    expect(row[0]!.resolved_at).not.toBeNull();
    expect(row[0]!.resolved_by).toBeNull();
    void c;
  });

  it('URL-12 soft 404 (200 with "page not found" title) is a Warning', async () => {
    await watch('/products/soft');
    env.store.set('/products/soft', {
      status: 200,
      body: '<html><head><title>Page not found</title></head></html>',
    });
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    expect((await env.issues())[0]).toMatchObject({
      severity: 'warning',
      fingerprint: 'URL.SOFT_404|/products/soft',
    });
  });

  it('URL-13 password-protected storefront creates no content issue, one SITE.LOCKED warning', async () => {
    await watch('/products/l');
    env.store.set('/products/l', {
      status: 200,
      body: '<form action="/password" method="post"></form>',
    });
    await env.due();
    await env.sweep();
    const issues = await env.issues();
    expect(issues.map((i) => i.fingerprint)).toEqual(['SITE.LOCKED|*']);
    expect(issues[0]!.severity).toBe('warning');
  });
});
