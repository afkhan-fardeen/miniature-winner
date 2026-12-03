import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { imageFindings } from '@/lib/engine/detect';
import { makeEnv, type Env } from './env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const cdn = (n: string) => `https://cdn.shopify.com/s/files/1/${n}.jpg`;
async function product(
  path: string,
  images: string[],
  o: { watchlisted?: boolean; source?: 'sitemap' | 'products_json' } = {},
) {
  const r = await env.addResource(path, {
    checks: ['img'],
    images,
    watchlisted: o.watchlisted,
    source: o.source ?? 'products_json',
  });
  for (const im of images)
    if (!env.store.routes.has(new URL(im).pathname)) env.store.image(new URL(im).pathname);
  return r;
}
const run = async () => {
  await env.due();
  await env.sweep();
  await env.drain({ pull: true });
};

describe('IMG checks', () => {
  it('IMG-01 empty images in the product record: Warning "no product image", subtype missing_in_record', async () => {
    await product('/products/noimg', []);
    await run();
    const i = await env.issues();
    expect(i).toHaveLength(1);
    expect(i[0]).toMatchObject({ severity: 'warning', fingerprint: 'IMG.NONE|/products/noimg' });
    expect(i[0]!.evidence).toMatchObject({ detail: { subtype: 'missing_in_record' } });
  });

  it('IMG-02 featured image 404 on a watchlist product is Critical; a secondary image is a Warning', async () => {
    await product('/products/w', [cdn('main'), cdn('second')], { watchlisted: true });
    env.store.status('/s/files/1/main.jpg', 404);
    env.store.status('/s/files/1/second.jpg', 404);
    await run();
    const i = await env.issues();
    const bySubject = Object.fromEntries(i.map((x) => [x.fingerprint, x.severity]));
    expect(bySubject['IMG.MISSING|/products/w#/s/files/1/main.jpg']).toBe('critical');
    expect(bySubject['IMG.MISSING|/products/w#/s/files/1/second.jpg']).toBe('warning');
  });

  it('IMG-03 HEAD not supported: ranged GET fallback, result ok', async () => {
    const c = (await product('/products/nohead', [cdn('nh')])).checks.img!;
    env.store.setMethod('HEAD', '/s/files/1/nh.jpg', { status: 405 });
    await env.due();
    await env.sweep();
    const get = env.store.requests({ method: 'GET', path: '/s/files/1/nh.jpg' });
    expect(get).toHaveLength(1);
    expect(get[0]!.headers['range']).toBe('bytes=0-1023');
    expect(await env.issues()).toHaveLength(0);
    const r = await env.q<{ last_outcome: string }>(
      `select last_outcome from public.checks where id = '${c}'`,
    );
    expect(r[0]!.last_outcome).toBe('ok');
  });

  it('IMG-04 soft-404 image (200 text/html): "not an image" issue', async () => {
    await product('/products/soft', [cdn('soft')]);
    env.store.set('/s/files/1/soft.jpg', {
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: '<html>nope</html>',
    });
    await run();
    const i = await env.issues();
    expect(i).toHaveLength(1);
    expect(i[0]!.evidence).toMatchObject({ detail: { reason: 'not_image' } });
  });

  it('IMG-05 transient CDN error (503 then 200): no issue', async () => {
    await product('/products/tr', [cdn('tr')]);
    env.store.setMethod('HEAD', '/s/files/1/tr.jpg', [
      { status: 503 },
      { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': '2048' } },
    ]);
    await run();
    expect(await env.issues()).toHaveLength(0);
  });

  it('IMG-06 shared image across 5 products: one request inside the cache window', async () => {
    for (let k = 0; k < 5; k++) await product(`/products/s${k}`, [cdn('shared')]);
    await env.due();
    await env.sweep();
    expect(env.store.requests({ path: '/s/files/1/shared.jpg' })).toHaveLength(1);
    const ok = await env.q(
      `select 1 from public.checks where kind = 'img' and last_outcome = 'ok'`,
    );
    expect(ok).toHaveLength(5);
  });

  it('IMG-07 bandwidth ceiling: 200 images, never more than 2 KB read per image', async () => {
    for (let k = 0; k < 40; k++)
      await product(
        `/products/b${k}`,
        [0, 1, 2, 3, 4].map((j) => cdn(`b${k}-${j}`)),
      );
    env.store.setMethod('HEAD', '/s/files/1/b0-0.jpg', { status: 405 }); // exercise the ranged fallback too
    await env.due();
    await env.sweep();
    const reqs = env.store.requests({ path: /\/s\/files\// });
    expect(reqs.length).toBeGreaterThanOrEqual(200);
    expect(Math.max(...reqs.map((r) => r.bytesServed))).toBeLessThanOrEqual(2048);
  }, 120_000);

  it('IMG-08 subtype separation: missing_in_record and url_fails are different codes and keys', () => {
    const a = imageFindings('/products/a', [], new Map(), { listKnown: true });
    const b = imageFindings(
      '/products/b',
      [{ src: cdn('x'), position: 0 }],
      new Map([[cdn('x'), { ok: false, status: 404, reason: 'status' as const }]]),
      { listKnown: true },
    );
    expect(a.findings[0]).toMatchObject({
      code: 'IMG.NONE',
      detail: { subtype: 'missing_in_record' },
    });
    expect(b.findings[0]).toMatchObject({ code: 'IMG.MISSING', detail: { subtype: 'url_fails' } });
  });

  it('IMG-09 sitemap-only mode (product list unknown) never invents IMG.NONE', async () => {
    await product('/products/unknown', [], { source: 'sitemap' });
    await run();
    expect(await env.issues()).toHaveLength(0);
  });
});
