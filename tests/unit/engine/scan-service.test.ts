import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEngineScanService } from '@/lib/engine/scan-service';
import { sitemapXml } from '../../fixtures/fakestore';
import { SITE_B } from '../../db/harness';
import { SITE_A, makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const svc = (canAccess: (id: string) => Promise<boolean> = async () => true) =>
  createEngineScanService(env.deps.db, { canAccess, now: () => new Date() });

describe('engine scan service (first scan, progress, scan now)', () => {
  it('SCH-09 first scan creates the site sitemap check and discovery job once, and progresses to done', async () => {
    env.store.set('/sitemap.xml', {
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: sitemapXml(['/products/a'], 'shop-a.example.com'),
    });
    env.store.page('/products/a');
    env.store.page('/');
    env.store.productsJson([{ handle: 'a' }]);
    const s = svc();
    expect((await s.getProgress(SITE_A)).state).toBe('not_started');
    expect(await s.startFirstScan(SITE_A)).toEqual({ started: true });
    expect(await s.startFirstScan(SITE_A)).toEqual({ started: true });
    expect(
      await env.q(`select 1 from public.checks where site_id = '${SITE_A}' and kind = 'prs'`),
    ).toHaveLength(1);
    expect(await env.q(`select 1 from public.jobs where kind = 'discovery'`)).toHaveLength(1);
    expect((await s.getProgress(SITE_A)).state).toBe('running');
    await env.drain();
    await env.due();
    await env.sweep();
    await env.due();
    await env.sweep();
    const p = await s.getProgress(SITE_A);
    expect(p.stages.map((x) => x.key)).toEqual(['discover', 'pages', 'images', 'seo']);
    expect(p.state).toBe('done');
    expect(
      (await env.q<{ n: number }>(`select count(*)::int n from public.resources`))[0]!.n,
    ).toBeGreaterThan(0);
  });

  it('SEC-44 sites the caller cannot access, unverified sites and malformed ids never start', async () => {
    expect(await svc(async () => false).startFirstScan(SITE_A)).toEqual({ started: false });
    expect(await svc().startFirstScan('not-a-uuid')).toEqual({ started: false });
    await env.pg.exec(
      `update public.sites set status = 'pending_verification' where id = '${SITE_A}'`,
    );
    expect(await svc().startFirstScan(SITE_A)).toEqual({ started: false });
    expect(await svc(async (id: string) => id === SITE_A).startFirstScan(SITE_B)).toEqual({
      started: false,
    });
  });

  it('SCH-10 scan now makes checks due once per 10 minutes', async () => {
    await env.addResource('/products/a', { checks: ['url'] });
    await env.pg.exec(`update public.checks set next_due_at = now() + interval '1 day'`);
    const s = svc();
    expect(await s.runScanNow(SITE_A)).toEqual({ started: true });
    const due = await env.q<{ n: number }>(
      `select count(*)::int n from public.checks where next_due_at <= now()`,
    );
    expect(due[0]!.n).toBe(1);
    expect(await s.runScanNow(SITE_A)).toEqual({ started: false, reason: 'cooldown' });
  });
});
