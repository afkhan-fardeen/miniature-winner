import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { classifyRedirect, meaningfulHops } from '@/lib/engine/detect';
import { ORG_A, SITE_A, makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const HOSTS = ['shop-a.example.com'];
async function rdr(
  path: string,
  baseline: string | null | undefined,
  o: { watchlisted?: boolean } = { watchlisted: true },
) {
  const r = await env.addResource(path, { checks: ['rdr'], watchlisted: o.watchlisted ?? false });
  if (baseline !== undefined) {
    await env.q(
      `insert into public.redirect_snapshots (resource_id, site_id, org_id, source_path, destination_path, hops) values ($1, $2, $3, $4, $5, 1)`,
      [r.resourceId, SITE_A, ORG_A, path, baseline],
    );
  }
  return r;
}
const run = async () => {
  await env.due();
  await env.sweep();
  await env.drain({ pull: true });
};
const fps = async () => (await env.issues()).map((i) => `${i.severity}:${i.fingerprint}`);

describe('RDR checks', () => {
  it('RDR-01 destination changed: Warning with old and new destination', async () => {
    await rdr('/old', '/new');
    env.store.redirect('/old', '/collections/sale').page('/collections/sale');
    await run();
    const i = await env.issues();
    expect(await fps()).toContain('warning:RDR.DEST_CHANGED|/old');
    expect(i.find((x) => x.fingerprint === 'RDR.DEST_CHANGED|/old')!.evidence).toMatchObject({
      detail: { before: '/new', after: '/collections/sale' },
    });
  });

  it('RDR-02 redirect loop: Critical issue with the chain recorded, stopped by loop detection', async () => {
    const r = await rdr('/a', '/b');
    env.store.redirect('/a', '/b').redirect('/b', '/a');
    await run();
    expect(await fps()).toContain('critical:RDR.LOOP|/a');
    const res = await env.q<{ redirect_chain: unknown[] }>(
      `select redirect_chain from public.check_results where check_id = '${r.checks.rdr}' and outcome = 'fail'`,
    );
    expect(res[0]!.redirect_chain.length).toBeGreaterThanOrEqual(2);
  });

  it('RDR-03 long chain: Warning over RDR_CHAIN_WARN_HOPS 3; raising the threshold to 5 removes it', async () => {
    await rdr('/c0', '/c4');
    env.store
      .redirect('/c0', '/c1')
      .redirect('/c1', '/c2')
      .redirect('/c2', '/c3')
      .redirect('/c3', '/c4')
      .page('/c4');
    await run();
    expect(await fps()).toContain('warning:RDR.CHAIN|/c0');
    await env.pg.exec(
      `delete from public.issues; delete from public.jobs; delete from public.alerts_outbox`,
    );
    env.deps.cfg.RDR_CHAIN_WARN_HOPS = 5;
    await run();
    expect(await fps()).toEqual([]);
  });

  it('RDR-04 destination 404: Critical on a watchlist source, Warning otherwise', async () => {
    await rdr('/w', '/dest');
    await rdr('/n', '/dest', { watchlisted: false });
    env.store.redirect('/w', '/dest').redirect('/n', '/dest').status('/dest', 404);
    await run();
    const f = await fps();
    expect(f).toContain('critical:RDR.DEST_404|/w');
    expect(f).toContain('warning:RDR.DEST_404|/n');
  });

  it('RDR-05 destination transient 5xx (503 then 200): no issue', async () => {
    await rdr('/t', '/dest');
    env.store
      .redirect('/t', '/dest')
      .set('/dest', [{ status: 503 }, { status: 200, body: '<title>ok</title>' }]);
    await run();
    expect(await fps()).toEqual([]);
  });

  it('RDR-06 marked expected: no alert for that destination; a later change alerts again', async () => {
    const r = await rdr('/old', '/new');
    env.store.redirect('/old', '/collections/sale').page('/collections/sale');
    // merchant marks the observed destination as expected: a new baseline snapshot replaces the old one
    await env.q(
      `insert into public.redirect_snapshots (resource_id, site_id, org_id, source_path, destination_path, hops, captured_at) values ($1, $2, $3, '/old', '/collections/sale', 1, now() + interval '1 second')`,
      [r.resourceId, SITE_A, ORG_A],
    );
    await run();
    expect(await fps()).toEqual([]);
    env.store.redirect('/old', '/collections/other').page('/collections/other');
    await env.pg.exec(`delete from public.jobs`);
    await run();
    expect(await fps()).toContain('warning:RDR.DEST_CHANGED|/old');
  });

  it('RDR-07 locale redirect: ignored by default, flagged when "ignore locale redirects" is off', async () => {
    await rdr('/products/x', '/products/x');
    env.store.redirect('/products/x', '/en-ae/products/x').page('/en-ae/products/x');
    await run();
    expect(await fps()).toEqual([]);
    await env.pg.exec(
      `update public.sites set settings = '{"ignore_locale_redirects": false}'::jsonb where id = '${SITE_A}'`,
    );
    await env.pg.exec(`delete from public.jobs`);
    await run();
    expect(await fps()).toContain('warning:RDR.DEST_CHANGED|/products/x');
  });

  it('RDR-08 baseline canonicalisation: http to https and www to apex hops never count', () => {
    const hops = [
      { url: 'http://shop-a.example.com/p' },
      { url: 'https://shop-a.example.com/p' },
      { url: 'https://www.shop-a.example.com/p' },
    ];
    expect(meaningfulHops(hops)).toBe(0);
    const r = classifyRedirect(
      {
        ok: true,
        outcome: 'ok',
        status: 200,
        url: 'https://shop-a.example.com/p',
        headers: {},
        body: '',
        bytes: 0,
        hops: hops.map((h) => ({ ...h, status: 301 })),
      },
      { path: '/p', siteHosts: HOSTS, baseline: null },
    );
    expect(r.kind).toBe('pass');
  });

  it('RDR-09 leaves the verified domain: recorded, not followed, Warning flagged "leaves site"', async () => {
    await rdr('/ext', undefined);
    env.store.redirect('/ext', 'https://other-shop.example.org/landing');
    await run();
    expect(await fps()).toContain('warning:RDR.DEST_CHANGED|/ext');
    const i = (await env.issues())[0]!;
    expect(i.evidence).toMatchObject({
      detail: { external: true, after: 'https://other-shop.example.org/landing' },
    });
    expect(env.store.requests({ path: '/landing' })).toHaveLength(0);
  });

  it('RDR-10 first observation stores the baseline and raises nothing', async () => {
    const r = await rdr('/first', undefined);
    env.store.redirect('/first', '/collections/a').page('/collections/a');
    await run();
    expect(await fps()).toEqual([]);
    const s = await env.q<{ destination_path: string }>(
      `select destination_path from public.redirect_snapshots where resource_id = '${r.resourceId}'`,
    );
    expect(s[0]!.destination_path).toBe('/collections/a');
  });

  it('RDR-11 irrelevant destination: old product landing on the homepage is advisory', () => {
    const r = classifyRedirect(
      {
        ok: true,
        outcome: 'ok',
        status: 200,
        url: 'https://shop-a.example.com/',
        headers: {},
        body: '',
        bytes: 0,
        hops: [
          { url: 'https://shop-a.example.com/products/old-shoe', status: 301 },
          { url: 'https://shop-a.example.com/', status: 200 },
        ],
      },
      { path: '/products/old-shoe', siteHosts: HOSTS, baseline: '/' },
    );
    expect(r.findings.map((f) => f.code)).toEqual(['RDR.IRRELEVANT']);
  });
});
