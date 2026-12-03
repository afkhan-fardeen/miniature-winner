import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseSitemap } from '@/lib/engine/sitemap';
import { ORG_A, SITE_A } from './env';
import { makeEnv, type Env } from './env';

let env: Env;
let prs: string;
beforeEach(async () => {
  env = await makeEnv();
  const r = await env.q<{ id: string }>(
    `insert into public.checks (site_id, org_id, kind, interval_seconds) values ('${SITE_A}', '${ORG_A}', 'prs', 900) returning id::text as id`,
  );
  prs = r[0]!.id;
  env.store.page('/'); // homepage added by discovery
  env.store.sitemapIndex(['/sitemap_products_1.xml']);
}, 60_000);
afterEach(async () => env.pg.close());

const known = async (paths: string[], o: { watchlisted?: string[] } = {}) => {
  for (const p of paths) {
    const r = await env.addResource(p, { checks: [], watchlisted: o.watchlisted?.includes(p) });
    await env.pg.exec(
      `update public.resources set last_in_sitemap_at = now() - interval '1 hour' where id = '${r.resourceId}'`,
    );
  }
};
const runPrs = async (o: { pull?: boolean } = {}) => {
  await env.pg.exec(
    `update public.checks set next_due_at = now() - interval '1 second' where id = '${prs}'`,
  );
  await env.pg.exec(`delete from public.jobs where status = 'done'`);
  await env.sweep(o);
};
const ageSnapshots = () =>
  env.pg.exec(
    `update public.sitemap_snapshots set fetched_at = fetched_at - interval '20 minutes'`,
  );
const prsIssues = async () => (await env.issues()).filter((i) => i.fingerprint.startsWith('PRS'));
const state = (p: string) =>
  env
    .q<{ state: string }>(
      `select state::text as state from public.resources where url_path = '${p}'`,
    )
    .then((r) => r[0]!.state);

describe('PRS checks', () => {
  it('PRS-01 watchlist product disappears: Critical only after the sitemap re-fetch confirms and the page 404s', async () => {
    await known(['/products/a', '/products/b', '/products/c'], { watchlisted: ['/products/a'] });
    env.store.sitemap(['/products/b', '/products/c']);
    env.store.status('/products/a', 404);
    await runPrs();
    expect(await prsIssues()).toHaveLength(0); // first absence is only recorded
    await ageSnapshots();
    await runPrs();
    const i = await prsIssues();
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({ severity: 'critical', fingerprint: 'PRS.GONE|/products/a' });
    expect(await state('/products/a')).toBe('missing');
  });

  it('PRS-02 left sitemap but page live: Info PRS.SITEMAP_ONLY_MISSING (04-engine.md), not Critical', async () => {
    await known(['/products/a', '/products/b'], { watchlisted: ['/products/a'] });
    env.store.sitemap(['/products/b']);
    env.store.page('/products/a');
    await runPrs();
    await ageSnapshots();
    await runPrs();
    const i = await prsIssues();
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({
      severity: 'info',
      fingerprint: 'PRS.SITEMAP_ONLY_MISSING|/products/a',
    });
  });

  it('PRS-03 non-watchlist disappearance (404) is a Warning', async () => {
    await known(['/products/a', '/products/b']);
    env.store.sitemap(['/products/b']);
    env.store.status('/products/a', 404);
    await runPrs();
    await ageSnapshots();
    await runPrs();
    expect((await prsIssues())[0]).toMatchObject({
      severity: 'warning',
      fingerprint: 'PRS.GONE|/products/a',
    });
  });

  it('PRS-04 sitemap 500: no diff, no disappearance issues, previous state kept', async () => {
    await known(['/products/a', '/products/b']);
    env.store.set('/sitemap_products_1.xml', { status: 500 });
    await runPrs();
    expect(await prsIssues()).toHaveLength(0);
    expect(await env.q(`select 1 from public.sitemap_snapshots`)).toHaveLength(0);
    expect(await state('/products/a')).toBe('active');
  });

  it('PRS-05 malformed and truncated XML are fetch failures, previous snapshot kept', async () => {
    await known(['/products/a', '/products/b']);
    env.store.set('/sitemap_products_1.xml', {
      status: 200,
      body: '<urlset><url><loc>https://shop-a.example.com/products/b</loc></url>',
    });
    await runPrs();
    await env.pg.exec(`update public.checks set consecutive_failures = 0`);
    env.store.set('/sitemap_products_1.xml', { status: 200, body: '<not-xml', truncateAt: 4 });
    await runPrs();
    expect(await prsIssues()).toHaveLength(0);
    expect(await state('/products/a')).toBe('active');
    expect(await env.q(`select 1 from public.sitemap_snapshots`)).toHaveLength(0);
  });

  it('PRS-12 a sitemap that keeps failing raises one anomaly Warning on the second run, never a disappearance', async () => {
    await known(['/products/a']);
    env.store.set('/sitemap_products_1.xml', { status: 500 });
    await runPrs();
    expect(await prsIssues()).toHaveLength(0);
    await runPrs();
    const i = await prsIssues();
    expect(i).toHaveLength(1);
    expect(i[0]!.fingerprint).toMatch(/^PRS\.SITEMAP_ANOMALY\|/);
    expect(await state('/products/a')).toBe('active');
  });

  it('PRS-06 sitemap shrinks 90%: held and re-fetched, one "sitemap anomaly" Warning if it persists, no per-product issues', async () => {
    const paths = Array.from({ length: 100 }, (_, i) => `/products/p${i}`);
    await env.pg.exec(
      `insert into public.resources (site_id, org_id, kind, url_path, last_in_sitemap_at) select '${SITE_A}', '${ORG_A}', 'product', '/products/p' || g, now() - interval '1 hour' from generate_series(0, 99) g`,
    );
    env.store.sitemap(paths.slice(0, 10));
    await runPrs();
    expect(await prsIssues()).toHaveLength(0);
    const held = await env.q(`select 1 from public.jobs where dedupe_key like '%:confirm:%'`);
    expect(held).toHaveLength(1);
    await env.pg.exec(
      `update public.sitemap_snapshots set fetched_at = fetched_at - interval '2 minutes'`,
    );
    await env.pg.exec(`update public.jobs set run_after = now() where status = 'queued'`);
    await env.drain({ pull: true });
    const i = await prsIssues();
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({ severity: 'warning' });
    expect(i[0]!.fingerprint).toMatch(/^PRS\.SITEMAP_ANOMALY\|/);
    expect(await state('/products/p50')).toBe('active');
  });

  it('PRS-07 new product: resource and checks created, Info only; over the plan cap it is flagged not monitored', async () => {
    await known(['/products/a']);
    await env.pg.exec(`update public.entitlements set max_urls = 2 where org_id = '${ORG_A}'`);
    env.store.sitemap(['/products/a', '/products/new1', '/products/new2']);
    await runPrs();
    const rows = await env.q<{ url_path: string; monitored: boolean }>(
      `select url_path, monitored from public.resources where kind = 'product' order by url_path`,
    );
    expect(rows.map((r) => r.url_path)).toEqual([
      '/products/a',
      '/products/new1',
      '/products/new2',
    ]);
    const all = await env.q<{ monitored: boolean }>(`select monitored from public.resources`);
    expect(all.filter((r) => r.monitored)).toHaveLength(2); // cap is pooled over every resource, including the homepage
    expect(rows.filter((r) => !r.monitored).length).toBeGreaterThan(0); // "not monitored (limit)"
    const checks = await env.q(
      `select 1 from public.checks c join public.resources r on r.id = c.resource_id where r.url_path = '/products/new1'`,
    );
    expect(checks.length).toBeGreaterThanOrEqual(3); // url, seo, img
    expect(await prsIssues()).toHaveLength(0);
  });

  it('PRS-08 product returns to the sitemap: issue auto-resolves after RESOLVE_PASSES', async () => {
    await known(['/products/a', '/products/b'], { watchlisted: ['/products/a'] });
    env.store.sitemap(['/products/b']);
    env.store.status('/products/a', 404);
    await runPrs();
    await ageSnapshots();
    await runPrs();
    expect((await prsIssues())[0]!.severity).toBe('critical');
    env.store.sitemap(['/products/a', '/products/b']);
    await runPrs();
    expect((await prsIssues())[0]!.status).toBe('open'); // first pass
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await runPrs();
    expect((await prsIssues())[0]!.status).toBe('resolved');
    expect(await state('/products/a')).toBe('active');
  });

  it('PRS-09 one child sitemap fails: only that child is skipped, the others are diffed', async () => {
    env.store.sitemapIndex(['/sitemap_products_1.xml', '/sitemap_collections_1.xml']);
    await known(['/products/a', '/products/b']);
    await env.addResource('/collections/x', { kind: 'collection', checks: [] });
    await env.pg.exec(
      `update public.resources set last_in_sitemap_at = now() - interval '1 hour' where url_path = '/collections/x'`,
    );
    env.store.sitemap(['/products/b']);
    env.store.set('/sitemap_collections_1.xml', { status: 500 });
    await runPrs();
    expect(
      await env.q(
        `select 1 from public.sitemap_diffs where url_path = '/products/a' and change = 'removed'`,
      ),
    ).toHaveLength(1);
    expect(await state('/collections/x')).toBe('active');
    expect(await prsIssues()).toHaveLength(0);
  });

  it('PRS-10 parses a 50,000-URL sitemap, removes duplicates, and fails on missing closing tag', () => {
    const urls = Array.from(
      { length: 50_000 },
      (_, i) => `https://shop-a.example.com/products/p${i}`,
    );
    const xml = `<urlset>${[...urls, urls[0]!].map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
    const t = Date.now();
    const p = parseSitemap(xml);
    expect(p.ok && p.value.locs.length).toBe(50_000);
    expect(Date.now() - t).toBeLessThan(3000);
    expect(parseSitemap(xml.slice(0, -10)).ok).toBe(false);
  });

  it('PRS-11 intentionally unpublished (excluded) product leaving the sitemap raises nothing', async () => {
    await known(['/products/a', '/products/b']);
    await env.pg.exec(
      `update public.resources set state = 'excluded' where url_path = '/products/a'`,
    );
    env.store.sitemap(['/products/b']);
    env.store.status('/products/a', 404);
    await runPrs();
    await ageSnapshots();
    await runPrs();
    expect(await prsIssues()).toHaveLength(0);
    expect(await state('/products/a')).toBe('excluded');
  });
});
