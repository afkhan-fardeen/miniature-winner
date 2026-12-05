import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineDb } from '@/lib/db';
import { processJob } from '@/lib/engine/process';
import { ORG_A, SITE_A, makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const enqueue = async (payload: Record<string, unknown> = { page: 1 }) => {
  await env.pg.exec(
    `insert into public.jobs (org_id, site_id, kind, host, priority, dedupe_key, payload) values ('${ORG_A}', '${SITE_A}', 'discovery', 'shop-a.example.com', 30, 'disc:${Math.random()}', '${JSON.stringify(payload)}')`,
  );
  await env.pg.exec('set role engine');
  try {
    const [j] = await engineDb.claimJobs(env.deps.db, 'w');
    return await processJob(env.deps, j!, 'w');
  } finally {
    await env.pg.exec('reset role');
  }
};
const collectionsJson = (handles: string[]) =>
  env.store.set('/collections.json', {
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ collections: handles.map((handle) => ({ handle })) }),
  });
const flag = async () =>
  (
    await env.q<{ value: { mode: string } }>(
      `select value from public.system_flags where key = 'discovery.${SITE_A}'`,
    )
  )[0]?.value.mode;

describe('discovery feeds', () => {
  it('PRS-16 the last products page queues /collections.json, which creates collection resources and checks', async () => {
    env.store.productsJson([{ handle: 'a' }]);
    collectionsJson(['summer', 'sale']);
    await enqueue();
    const next = await env.q<{ payload: { page: number; resource: string } }>(
      `select payload from public.jobs where status = 'queued' and dedupe_key like '%:c1'`,
    );
    expect(next[0]!.payload).toEqual({ page: 1, resource: 'collections' });
    expect(await enqueue({ page: 1, resource: 'collections' })).toMatchObject({ status: 'done' });
    const res = await env.q<{ url_path: string; kind: string }>(
      `select url_path, kind::text as kind from public.resources order by url_path`,
    );
    expect(res).toEqual([
      { url_path: '/collections/sale', kind: 'collection' },
      { url_path: '/collections/summer', kind: 'collection' },
      { url_path: '/products/a', kind: 'product' },
    ]);
    const checks = await env.q<{ kind: string }>(
      `select c.kind::text as kind from public.checks c join public.resources r on r.id = c.resource_id where r.kind = 'collection' order by 1`,
    );
    expect(checks.length).toBeGreaterThan(0);
    expect(await flag()).toBe('products_json');
  });

  it('PRS-17 re-running discovery is idempotent (no duplicate resources, assets or checks)', async () => {
    env.store.productsJson([
      { handle: 'a', images: [{ src: 'https://cdn.shopify.com/s/files/1/a.jpg', position: 1 }] },
    ]);
    await enqueue();
    const counts = async () => ({
      resources: (await env.q(`select 1 from public.resources`)).length,
      assets: (await env.q(`select 1 from public.resource_assets`)).length,
      checks: (await env.q(`select 1 from public.checks`)).length,
    });
    const first = await counts();
    await enqueue();
    expect(await counts()).toEqual(first);
    expect(first.resources).toBe(1);
  });

  it('PRS-18 a bot-challenged or blocked products.json means sitemap-only mode, never a failed job', async () => {
    env.store.set('/products.json', {
      status: 403,
      headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
      body: '<html>Just a moment...</html>',
    });
    expect(await enqueue()).toMatchObject({ status: 'done', kind: 'discovery' });
    expect(await flag()).toBe('sitemap_only');
    expect(await env.q(`select 1 from public.jobs where dedupe_key like '%:c1'`)).toHaveLength(0);
    // empty list while products exist elsewhere is also sitemap-only
    env.store.productsJson([]);
    await enqueue();
    expect(await flag()).toBe('sitemap_only');
  });

  it('D7 plan URL cap is pooled across the organisation and applied at discovery', async () => {
    await env.pg.exec(`
      update public.entitlements set max_urls = 3 where org_id = '${ORG_A}';
      insert into public.sites (id, org_id, domain, status) values ('aaaaaaaa-2222-0000-0000-0000000000b2', '${ORG_A}', 'second.example.com', 'verified');
      insert into public.resources (site_id, org_id, kind, url_path, source, monitored) values
        ('aaaaaaaa-2222-0000-0000-0000000000b2', '${ORG_A}', 'page', '/a', 'sitemap', true),
        ('aaaaaaaa-2222-0000-0000-0000000000b2', '${ORG_A}', 'page', '/b', 'sitemap', true);
    `);
    env.store.productsJson(['x', 'y', 'z'].map((handle) => ({ handle })));
    await enqueue();
    const m = await env.q<{ n: number }>(
      `select count(*)::int n from public.resources where site_id = '${SITE_A}' and monitored`,
    );
    // 3 allowed in total, 2 already used by the other site, so one product stays monitored
    expect(m[0]!.n).toBe(1);
  });
});
