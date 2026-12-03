import { describe, expect, it } from 'vitest';
import {
  createFixtureRepository,
  createFixtureScanService,
  createFixtureVerification,
} from '@/app/_data/fixtures';
import { instructionsFor } from '@/app/_data/ports';

const user = () => `u-${Math.random().toString(16).slice(2)}@example.com`;
const fresh = () => `new-${Math.random().toString(16).slice(2, 8)}@example.com`;

describe('fixture repository', () => {
  it('seeds a demo site with issues for normal users and nothing for new users', async () => {
    const r = createFixtureRepository(user());
    expect((await r.listSites()).length).toBe(1);
    const s = (await r.listSites())[0]!;
    const page = await r.listIssues(s.id, { page: 1 });
    expect(page.total).toBeGreaterThan(5);
    await expect(createFixtureRepository(fresh()).listSites()).resolves.toEqual([]);
  });

  it('default issue filter shows new, open and acknowledged, sorted by severity', async () => {
    const r = createFixtureRepository(user());
    const s = (await r.listSites())[0]!;
    const page = await r.listIssues(s.id, { page: 1 });
    expect(page.rows.every((i) => ['new', 'open', 'acknowledged'].includes(i.status))).toBe(true);
    expect(page.rows[0]!.severity).toBe('critical');
    const crit = await r.listIssues(s.id, { page: 1, severity: 'critical', kind: 'PRS' });
    expect(crit.rows.every((i) => i.severity === 'critical' && i.kind === 'PRS')).toBe(true);
  });

  it('lifecycle actions update status; unknown ids count as failures', async () => {
    const r = createFixtureRepository(user());
    const s = (await r.listSites())[0]!;
    const [first] = (await r.listIssues(s.id, { page: 1 })).rows;
    const res = await r.applyIssueAction(s.id, [first!.id, 'nope'], { type: 'acknowledge' });
    expect(res).toEqual({ updated: 1, failed: 1 });
    expect((await r.getIssue(s.id, first!.id))!.status).toBe('acknowledged');
    await r.applyIssueAction(s.id, [first!.id], {
      type: 'ignore',
      duration: '7d',
      scope: 'resource',
    });
    const ignored = (await r.getIssue(s.id, first!.id))!;
    expect(ignored.status).toBe('ignored');
    expect(ignored.ignoredUntil).toBeTruthy();
  });

  it('does not leak issues across users (tenancy at the UI data boundary)', async () => {
    const a = createFixtureRepository(user());
    const b = createFixtureRepository(fresh());
    const s = (await a.listSites())[0]!;
    const issue = (await a.listIssues(s.id, { page: 1 })).rows[0]!;
    expect(await b.getIssue(s.id, issue.id)).toBeNull();
    expect(await b.getSite(s.id)).toBeNull();
  });

  it('validates domains, rejects duplicates and enforces the plan site limit (UI-05)', async () => {
    const r = createFixtureRepository(fresh()); // Starter: 1 site
    expect(await r.addSite('192.168.0.1')).toMatchObject({ ok: false, error: 'invalid' });
    expect(await r.addSite('localhost')).toMatchObject({ ok: false, error: 'invalid' });
    const ok = await r.addSite('https://Shop.Example.com/products');
    expect(ok).toMatchObject({ ok: true });
    if (ok.ok) expect(ok.site.domain).toBe('shop.example.com');
    expect(await r.addSite('shop.example.com')).toMatchObject({ ok: false, error: 'duplicate' });
    expect(await r.addSite('other.example.com')).toMatchObject({ ok: false, error: 'limit' });
  });

  it('caps the watchlist', async () => {
    const r = createFixtureRepository(user());
    const s = (await r.listSites())[0]!;
    const ids = (await r.listWatchlistCandidates(s.id)).map((c) => c.resourceId);
    expect((await r.saveWatchlist(s.id, ids.slice(0, 5))).ok).toBe(true);
    expect(
      (
        await r.saveWatchlist(
          s.id,
          Array.from({ length: 51 }, (_, i) => `x${i}`),
        )
      ).ok,
    ).toBe(false);
  });

  it('reverts nothing on prefs round trip', async () => {
    const r = createFixtureRepository(user());
    const p = await r.getPrefs();
    await r.savePrefs({ ...p, info: true });
    expect((await r.getPrefs()).info).toBe(true);
  });
});

describe('verification and first scan through the injected interfaces', () => {
  it('uses the real src/lib/security checks: DNS passes only when the record exists', async () => {
    const email = fresh();
    const repo = createFixtureRepository(email);
    const add = await repo.addSite('shop.verified-store.example.com');
    const miss = await repo.addSite('x.example.com'); // limit on Starter, so use a second user
    expect(miss.ok).toBe(false);
    if (!add.ok) throw new Error('add failed');
    const v = (await repo.getVerification(add.site.id))!;
    const ins = instructionsFor(v.host, v.token);
    expect(ins.dns.name).toBe('_klyroo.shop.verified-store.example.com');
    expect(ins.dns.value).toBe(`klyroo-verify=${v.token}`);
    expect(ins.meta.snippet).toContain('klyroo-site-verification');
    const svc = createFixtureVerification(email);
    expect(
      (
        await svc.check({
          host: v.host,
          token: v.token,
          tokenCreatedAt: v.createdAt,
          method: 'dns',
        })
      ).outcome,
    ).toBe('verified');
    expect(
      (
        await svc.check({
          host: v.host,
          token: v.token,
          tokenCreatedAt: v.createdAt,
          method: 'meta',
        })
      ).outcome,
    ).toBe('verified');
  });

  it('reports missing for an unverified host and inconclusive for an expired token', async () => {
    const email = fresh();
    const repo = createFixtureRepository(email);
    const add = await repo.addSite('plain.example.com');
    if (!add.ok) throw new Error('add failed');
    const v = (await repo.getVerification(add.site.id))!;
    const svc = createFixtureVerification(email);
    expect(
      (
        await svc.check({
          host: v.host,
          token: v.token,
          tokenCreatedAt: v.createdAt,
          method: 'dns',
        })
      ).outcome,
    ).toBe('missing');
    expect(
      (
        await svc.check({
          host: v.host,
          token: v.token,
          tokenCreatedAt: Date.now() - 15 * 86400000,
          method: 'dns',
        })
      ).outcome,
    ).toBe('inconclusive');
  });

  it('first scan trigger reports staged progress', async () => {
    const email = fresh();
    const repo = createFixtureRepository(email);
    const add = await repo.addSite('scan.example.com');
    if (!add.ok) throw new Error('add failed');
    const scans = createFixtureScanService(email);
    expect((await scans.getProgress(add.site.id)).state).toBe('not_started');
    expect(await scans.startFirstScan(add.site.id)).toEqual({ started: true });
    const p = await scans.getProgress(add.site.id);
    expect(p.state).toBe('running');
    expect(p.stages.map((s) => s.label)).toEqual([
      'Discovering URLs',
      'Checking pages',
      'Checking images',
      'Capturing SEO baseline',
    ]);
  });
});
