import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { engineDb } from '@/lib/db';
import { processJob } from '@/lib/engine/process';
import { ORG_A, SITE_A, makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const enqueue = async (page = 1) => {
  await env.pg.exec(
    `insert into public.jobs (org_id, site_id, kind, host, priority, dedupe_key, payload) values ('${ORG_A}', '${SITE_A}', 'discovery', 'shop-a.example.com', 30, 'disc:${page}:${Math.random()}', '{"page": ${page}}')`,
  );
  const [j] = await engineDb.claimJobs(env.deps.db, 'w');
  return processJob(env.deps, j!, 'w');
};

describe('discovery (products.json)', () => {
  it('PRS-13 products.json creates product resources with images and checks; sitemap-only mode on HTML is not an error', async () => {
    env.store.productsJson([
      {
        handle: 'black-leggings',
        images: [
          { src: 'https://cdn.shopify.com/s/files/1/a.jpg', position: 1 },
          { src: 'https://cdn.shopify.com/s/files/1/b.jpg', position: 2 },
        ],
      },
      { handle: 'no-images', images: [] },
    ]);
    await env.pg.exec('set role engine');
    expect(await enqueue()).toMatchObject({ status: 'done', kind: 'discovery' });
    await env.pg.exec('reset role');
    const res = await env.q<{ url_path: string; source: string }>(
      `select url_path, source::text as source from public.resources order by url_path`,
    );
    expect(res).toEqual([
      { url_path: '/products/black-leggings', source: 'products_json' },
      { url_path: '/products/no-images', source: 'products_json' },
    ]);
    expect(await env.q(`select 1 from public.resource_assets`)).toHaveLength(2);
    const kinds = await env.q<{ kind: string }>(
      `select distinct kind::text as kind from public.checks order by 1`,
    );
    expect(kinds.map((k) => k.kind)).toEqual(['img', 'seo', 'url']);
    // the product without images now yields IMG.NONE because the product list is known
    env.store.page('/products/no-images').image('/s/files/1/a.jpg').image('/s/files/1/b.jpg');
    await env.due('img');
    await env.sweep();
    await env.drain({ pull: true });
    expect((await env.issues()).map((i) => i.fingerprint)).toEqual([
      'IMG.NONE|/products/no-images',
    ]);
  });

  it('PRS-14 HTML or 404 instead of products.json falls back to sitemap-only mode and completes the job', async () => {
    env.store.set('/products.json', {
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: '<html>nope</html>',
    });
    expect(await enqueue()).toMatchObject({ status: 'done' });
    expect(await env.q(`select 1 from public.resources`)).toHaveLength(0);
    env.store.status('/products.json', 404);
    expect(await enqueue()).toMatchObject({ status: 'done' });
  });

  it('PRS-15 a full page of 250 products queues the next page', async () => {
    env.store.productsJson(Array.from({ length: 250 }, (_, i) => ({ handle: `p${i}` })));
    await enqueue();
    const next = await env.q<{ payload: { page: number } }>(
      `select payload from public.jobs where dedupe_key like 'discovery:%'`,
    );
    expect(next[0]!.payload.page).toBe(2);
  });
});
