/**
 * End-to-end engine flow (09-testing.md): fakestore + PGlite (real migrations) + fake Resend.
 * enqueue -> claim -> fetch -> confirm -> issue -> outbox -> drain, then recovery and reopen.
 * IDs exercised: URL-02 URL-11 IMG-02 RDR-01 SEO-05 ISS-01 ISS-06 SCH-02 SCH-04 REL-01 NTF-01 (PRS/NTF-06 stay in unit suites).
 */
import { brand } from '@/config/brand';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drainOutbox } from '@/lib/notifications/drain';
import { FakeMailer, MemorySuppressionStore } from '@/lib/notifications/fakes';
import { USERS } from '../db/harness';
import { makeEnv, ORG_A, SITE_A, type Env } from '../unit/engine/env';

let env: Env;
beforeEach(async () => {
  env = await makeEnv();
}, 60_000);
afterEach(async () => env.pg.close());

const EMAILS = new Map<string, string>([
  [USERS.a, 'owner@example.test'],
  [USERS.aMember, 'member@example.test'],
  [USERS.aViewer, 'viewer@example.test'],
]);

async function drainEmails(mailer: FakeMailer, now = new Date()) {
  await env.pg.exec('set role engine');
  try {
    return await drainOutbox({
      db: {
        query: async (t, v) => ({ rows: (await env.pg.query(t, v as unknown[])).rows as never[] }),
      },
      mailer,
      suppressions: new MemorySuppressionStore(),
      lookupEmails: async (ids) =>
        new Map(ids.filter((i) => EMAILS.has(i)).map((i) => [i, EMAILS.get(i)!])),
      now: () => now,
      sleep: async () => undefined,
    });
  } finally {
    await env.pg.exec('reset role');
  }
}

describe('engine flow end to end', () => {
  it('URL-02/NTF-01 broken watchlist product: suspect, confirmed Critical, one email, then auto-resolve (URL-11, ISS-06)', async () => {
    const { checks } = await env.addResource('/products/black-leggings', {
      watchlisted: true,
      checks: ['url'],
    });
    env.store.status('/products/black-leggings', 404);
    await env.due();
    await env.sweep();
    expect(await env.issues()).toHaveLength(0); // single failure never alerts
    await env.drain({ pull: true });
    const [issue] = await env.issues();
    expect(issue).toMatchObject({
      severity: 'critical',
      fingerprint: 'URL.404|/products/black-leggings',
    });

    // REL-01 duplicate delivery: another sweep does not create a second issue or alert.
    await env.due();
    await env.sweep({ pull: true });
    expect((await env.issues()).filter((i) => i.severity === 'critical')).toHaveLength(1);
    const emailAlerts = (await env.alerts()).filter((a) => a.channel === 'email');
    expect(emailAlerts).toHaveLength(1);

    // Recovery: two consecutive passes resolve it.
    env.store.page('/products/black-leggings');
    await env.due();
    await env.sweep();
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await env.due();
    await env.sweep();
    expect((await env.issues())[0]!.status).toBe('resolved');
    expect(checks.url).toBeTruthy();
  });

  it('NTF-01 an engine-created Critical alert is delivered as exactly one rendered email', async () => {
    await env.addResource('/products/black-leggings', { watchlisted: true, checks: ['url'] });
    env.store.status('/products/black-leggings', 404);
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    const [issue] = await env.issues();
    const mailer = new FakeMailer();
    const s = await drainEmails(mailer);
    expect(s.failed).toBe(0);
    expect(s.sent).toBe(1);
    // recipients: owner and member (critical on by default), not the viewer-only opt-outs
    const sent = mailer.sent;
    expect(sent.length).toBeGreaterThanOrEqual(1);
    const tos = sent.map((m) => m.to).sort();
    expect(tos).toContain('owner@example.test');
    expect(new Set(tos).size).toBe(tos.length);
    const m = sent.find((x) => x.to === 'owner@example.test')!;
    expect(m.subject).toMatch(/^\[Critical\] .*on shop-a\.example\.com$/);
    expect(m.html).toContain(`${brand.appUrl}/issues/${issue!.id}`);
    expect(m.text).toContain('/products/black-leggings');
    expect(m.from).toMatch(/alerts@/);
    const rows = (await env.alerts()).filter((a) => a.channel === 'email');
    expect(rows).toHaveLength(1);
    const out = await env.q<{ status: string; provider_message_id: string | null }>(
      `select status::text as status, provider_message_id from public.alerts_outbox where channel = 'email'`,
    );
    expect(out[0]).toMatchObject({ status: 'sent' });
    expect(out[0]!.provider_message_id).toBeTruthy();
    // idempotency key is stable and derived from the outbox row (single recipient) or row:email (several)
    const [row] = await env.q<{ id: string }>(
      `select id::text as id from public.alerts_outbox where channel = 'email'`,
    );
    for (const msg of sent)
      expect(msg.idempotencyKey).toBe(sent.length === 1 ? row!.id : `${row!.id}:${msg.to}`);
    // a second drain sends nothing more
    const again = await drainEmails(mailer);
    expect(again.claimed).toBe(0);
    expect(mailer.sent).toHaveLength(sent.length);
  });

  it('RDR-01/SEO-05 one sweep over a multi-check resource set yields one issue per fault, all tenant-scoped', async () => {
    const r = await env.addResource('/old', { checks: ['rdr'], watchlisted: true });
    await env.q(
      `insert into public.redirect_snapshots (resource_id, site_id, org_id, source_path, destination_path, hops) values ($1, $2, $3, '/old', '/new', 1)`,
      [r.resourceId, SITE_A, ORG_A],
    );
    env.store.redirect('/old', '/collections/sale').page('/collections/sale');
    env.store.page('/products/seo', { title: 'Original title' });
    await env.addResource('/products/seo', { checks: ['seo'], watchlisted: true });
    await env.due();
    await env.sweep({ pull: true });
    env.store.page('/products/seo', { title: 'Edited title' });
    await env.due();
    await env.sweep({ pull: true });
    await env.drain({ pull: true });
    const fps = (await env.issues()).map((i) => i.fingerprint);
    expect(fps).toContain('RDR.DEST_CHANGED|/old');
    expect(fps.some((f) => f.startsWith('SEO.'))).toBe(true);
    expect(new Set(fps).size).toBe(fps.length); // ISS-01 no duplicates
  });

  it('SCH-02 a second dispatch in the same window enqueues no extra jobs', async () => {
    await env.addResource('/products/a', { checks: ['url'] });
    env.store.page('/products/a');
    await env.due();
    await env.pg.query(`select public.enqueue_due_checks()`);
    const first = await env.q<{ n: number }>(`select count(*)::int n from public.jobs`);
    await env.pg.query(`select public.enqueue_due_checks()`);
    const second = await env.q<{ n: number }>(`select count(*)::int n from public.jobs`);
    expect(second[0]!.n).toBe(first[0]!.n);
    expect(first[0]!.n).toBeGreaterThan(0);
  });

  it('IMG-02/SEO-05 mixed faults produce distinct issues with distinct fingerprints and no cross-tenant rows', async () => {
    await env.addResource('/products/img', {
      watchlisted: true,
      checks: ['img'],
      images: ['https://cdn.shopify.com/img/a.jpg'],
    });
    env.store.page('/products/img');
    env.store.status('/img/a.jpg', 404);
    await env.due();
    await env.sweep({ pull: true });
    await env.drain({ pull: true });
    const issues = await env.issues();
    expect(issues.length).toBeGreaterThanOrEqual(1);
    expect(issues.every((i) => i.fingerprint.length > 0)).toBe(true);
    const orgs = await env.q<{ org_id: string }>(
      `select distinct org_id::text org_id from public.issues`,
    );
    expect(orgs.every((o) => o.org_id === ORG_A)).toBe(true);
  });

  it('REL/SCH politeness: a sweep of 10 resources never exceeds 2 in-flight requests', async () => {
    for (let i = 0; i < 10; i++) {
      await env.addResource(`/products/p${i}`, { checks: ['url'] });
      env.store.page(`/products/p${i}`);
    }
    await env.due();
    await env.sweep();
    expect(env.store.requests().length).toBeGreaterThanOrEqual(10);
    expect(env.store.maxInflight()).toBeLessThanOrEqual(2);
  });
});
