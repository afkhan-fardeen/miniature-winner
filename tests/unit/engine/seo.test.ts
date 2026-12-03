import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffSeo, extractSeo, seoHash, toSnapshot, volatileFields } from '@/lib/engine/seo';
import { makeEnv, SITE_A, type Env } from './env';
import { pageHtml } from '../../fixtures/fakestore';

describe('SEO parsing (pure)', () => {
  const url = 'https://shop-a.example.com/products/x';

  it('SEO-01 title extraction: entities decoded, whitespace trimmed, first head title wins (svg title ignored)', () => {
    const html = `<html><head><svg><title>Icon</title></svg><title>
      Black &amp; White&nbsp; Leggings &#8211; Shop </title></head><body><title>other</title></body></html>`;
    expect(extractSeo(html, {}, url).title).toBe('Black & White Leggings – Shop');
  });

  it('SEO-02 description absent (null) vs empty (""): distinct, and a change between them is detected', () => {
    const none = extractSeo('<head><title>t</title></head>', {}, url);
    const empty = extractSeo(
      '<head><title>t</title><meta name="description" content=""></head>',
      {},
      url,
    );
    expect(none.description).toBeNull();
    expect(empty.description).toBe('');
    expect(seoHash(none)).not.toBe(seoHash(empty));
    expect(
      diffSeo(toSnapshot(none), empty, { siteHosts: ['shop-a.example.com'] }).map((f) => f.code),
    ).toEqual(['SEO.DESC']);
  });

  it('SEO-03 canonical: relative resolved, two canonicals flagged, cross-host stored and flagged', () => {
    expect(
      extractSeo('<head><link rel="canonical" href="/products/x?a=1#f"></head>', {}, url).canonical,
    ).toBe('https://shop-a.example.com/products/x?a=1');
    expect(
      extractSeo(
        '<head><link rel="canonical" href="/a"><link rel="canonical" href="/b"></head>',
        {},
        url,
      ).multipleCanonicals,
    ).toBe(true);
    const prev = toSnapshot(
      extractSeo('<head><link rel="canonical" href="/products/x"></head>', {}, url),
    );
    const next = extractSeo(
      '<head><link rel="canonical" href="https://other.example.org/x"></head>',
      {},
      url,
    );
    const f = diffSeo(prev, next, { siteHosts: ['shop-a.example.com'] });
    expect(f[0]).toMatchObject({ code: 'SEO.CANONICAL', flags: { offDomain: true } });
  });

  it('SEO-07 page noise (footer timestamp, CSRF token) never changes the hash', () => {
    const a = extractSeo(pageHtml(), {}, url);
    const b = extractSeo(pageHtml(), {}, url);
    expect(seoHash(a)).toBe(seoHash(b));
  });

  it('SEO-11 casing-only change is Info SEO.CASE_ONLY; robots tokens are sorted and de-duplicated; X-Robots-Tag is covered', () => {
    const prev = toSnapshot(extractSeo('<head><title>black leggings</title></head>', {}, url));
    const next = extractSeo(
      '<head><title>Black Leggings</title><meta name="ROBOTS" content="NoFollow, noindex ,noindex"></head>',
      { 'x-robots-tag': 'noarchive' },
      url,
    );
    expect(next.robots).toEqual(['nofollow', 'noindex']);
    expect(next.xrobots).toEqual(['noarchive']);
    expect(
      diffSeo(prev, next, { siteHosts: ['shop-a.example.com'] })
        .map((f) => f.code)
        .sort(),
    ).toEqual(['SEO.CASE_ONLY', 'SEO.ROBOTS']);
  });

  it('SEO-12 volatile field (changed in 3 of the last 5 snapshots) is demoted', () => {
    const s = (t: string) => ({
      title: t,
      description: 'd',
      canonical: null,
      robots: [] as string[],
    });
    expect(volatileFields([s('d'), s('c'), s('b'), s('a'), s('a')])).toEqual(['title']);
    expect(volatileFields([s('b'), s('a'), s('a'), s('a'), s('a')])).toEqual([]);
  });
});

describe('SEO checks (integration)', () => {
  let env: Env;
  beforeEach(async () => {
    env = await makeEnv();
  }, 60_000);
  afterEach(async () => env.pg.close());

  async function seoRes(path: string, watchlisted = true) {
    return env.addResource(path, { checks: ['seo'], watchlisted });
  }
  const tick = async (pull = false) => {
    await env.due();
    await env.sweep({ pull });
  };
  const fps = async () => (await env.issues()).map((i) => `${i.severity}:${i.fingerprint}`);
  const snaps = () =>
    env.q<{ title: string }>(`select title from public.seo_snapshots order by captured_at`);

  it('SEO-04 noindex appears (meta or X-Robots-Tag): Critical on a watchlist page, Warning otherwise', async () => {
    await seoRes('/products/w');
    await seoRes('/products/n', false);
    env.store.page('/products/w').page('/products/n');
    await tick();
    env.store
      .page('/products/w', { robots: 'noindex' })
      .page('/products/n', { xRobots: 'noindex' });
    await tick();
    await env.drain({ pull: true });
    const f = await fps();
    expect(f).toContain('critical:SEO.ROBOTS|/products/w#robots');
    expect(f).toContain('warning:SEO.ROBOTS|/products/n#robots');
  });

  it('SEO-05 title changed: Warning with before and after, new snapshot', async () => {
    await seoRes('/products/t');
    env.store.page('/products/t', { title: 'Old title' });
    await tick();
    env.store.page('/products/t', { title: 'New title' });
    await tick();
    expect(await fps()).toEqual([]); // grace window: not yet
    await env.drain({ pull: true });
    expect(await fps()).toEqual(['warning:SEO.TITLE|/products/t#title']);
    expect((await env.issues())[0]!.evidence).toMatchObject({
      detail: { before: 'Old title', after: 'New title' },
    });
    expect((await snaps()).map((s) => s.title)).toEqual(['Old title', 'New title']);
  });

  it('SEO-06 no change over 10 fetches: one snapshot row, last_checked updated', async () => {
    const r = await seoRes('/products/u');
    env.store.page('/products/u');
    for (let i = 0; i < 10; i++) await tick();
    expect(await snaps()).toHaveLength(1);
    const c = await env.q<{ last_run_at: Date | null }>(
      `select last_run_at from public.checks where id = '${r.checks.seo}'`,
    );
    expect(c[0]!.last_run_at).not.toBeNull();
    expect(await env.issues()).toHaveLength(0);
  });

  it('SEO-08 ignored field: description changes are silent, title changes still alert', async () => {
    await env.pg.exec(
      `update public.sites set settings = '{"seo_ignored_fields": ["description"]}'::jsonb where id = '${SITE_A}'`,
    );
    await seoRes('/products/i');
    env.store.page('/products/i', { title: 'A', description: 'one' });
    await tick();
    env.store.page('/products/i', { title: 'B', description: 'two' });
    await tick();
    await env.drain({ pull: true });
    expect(await fps()).toEqual(['warning:SEO.TITLE|/products/i#title']);
  });

  it('SEO-09 grace window: title edited twice before confirmation yields one alert with the final value', async () => {
    await seoRes('/products/g');
    env.store.page('/products/g', { title: 'Start' });
    await tick();
    env.store.page('/products/g', { title: 'Edit 1' });
    await tick(); // suspect candidate = Edit 1
    env.store.page('/products/g', { title: 'Edit 2' });
    await env.drain({ pull: true }); // confirm job sees Edit 2 != candidate, starts a new round, then confirms Edit 2
    const issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]!.evidence).toMatchObject({ detail: { after: 'Edit 2' } });
    expect((await env.alerts()).filter((a) => a.channel === 'email')).toHaveLength(1);
  });

  it('SEO-10 bot wall served: snapshot not updated, no SEO alert, result recorded as blocked', async () => {
    await seoRes('/products/b');
    env.store.page('/products/b', { title: 'Real' });
    await tick();
    env.store.mode = 'challenge';
    await tick();
    expect(await env.issues()).toHaveLength(0);
    expect(await snaps()).toHaveLength(1);
    const r = await env.q(`select 1 from public.check_results where error_code = 'blocked'`);
    expect(r).toHaveLength(1);
  });

  it('SEO-13 noindex removed later auto-resolves the Critical issue instead of opening another', async () => {
    await seoRes('/products/r');
    env.store.page('/products/r');
    await tick();
    env.store.page('/products/r', { robots: 'noindex' });
    await tick();
    await env.drain({ pull: true });
    expect((await env.issues())[0]!.severity).toBe('critical');
    env.store.page('/products/r');
    await tick();
    await env.drain({ pull: true });
    expect((await env.issues())[0]!.status).toBe('open'); // first pass counted
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await tick();
    const i = await env.issues();
    expect(i).toHaveLength(1);
    expect(i[0]!.status).toBe('resolved');
  });
});
