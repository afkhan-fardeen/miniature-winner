/** BIL-01..BIL-10 (09-testing.md) plus checkout authorisation and the "entitlements only from the webhook" rule. PGlite, billing role. */
import { brand } from '@/config/brand';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakePolarClient, signedPolarRequest } from '@/lib/billing/fakes';
import { enforceSiteLimits } from '@/lib/billing/limits';
import { PLAN_LIMITS, planForProduct } from '@/lib/billing/plans';
import { BillingAuthError, openCustomerPortal, startCheckout } from '@/lib/billing/polar';
import { handlePolarWebhook, type BillingNotice } from '@/lib/billing/webhook';
import type { Queryable } from '@/lib/db/queryable';
import { USERS, asUser, createDb, seedTwoTenants } from '../../db/harness';

let pg: PGlite;
let db: Queryable;
const SECRET = 'whsec_' + Buffer.from('polar-test-secret-0123456789ab').toString('base64');
const PRODUCTS = { starter: ['prod_s'], growth: ['prod_g', 'prod_g_year'], scale: ['prod_sc'] };
const role = (r: string) => pg.exec(r === 'super' ? 'reset role' : `set role ${r}`);
const nowSec = () => Math.floor(Date.now() / 1000);
let notices: BillingNotice[] = [];
let alerts: string[] = [];

async function withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
  await pg.exec('begin');
  try {
    const out = await fn(db);
    await pg.exec('commit');
    return out;
  } catch (e) {
    await pg.exec('rollback');
    throw e;
  }
}
const deps = () => ({
  secrets: [SECRET],
  withTransaction,
  products: PRODUCTS,
  notify: async (n: BillingNotice) => void notices.push(n),
  operatorAlert: (m: string) => void alerts.push(m),
});

async function newOrg(): Promise<string> {
  const id = randomUUID();
  await role('super');
  await pg.query(`insert into public.orgs (id, name) values ($1, 'Org')`, [id]);
  await role('billing');
  return id;
}
const sub = (
  type: string,
  o: {
    org: string | null;
    subId?: string;
    product?: string;
    status?: string;
    modified?: string;
    cancel?: boolean;
  },
) => ({
  type,
  timestamp: new Date().toISOString(),
  data: {
    id: o.subId ?? `sub_${(o.org ?? 'none').slice(0, 8)}`,
    status: o.status ?? 'active',
    product_id: o.product ?? 'prod_g',
    customer_id: 'cus_1',
    customer: { id: 'cus_1', external_id: o.org },
    cancel_at_period_end: o.cancel ?? false,
    current_period_end: '2027-01-01T00:00:00Z',
    modified_at: o.modified ?? new Date().toISOString(),
    metadata: {},
  },
});
async function send(
  body: unknown,
  eventId = `evt_${randomUUID()}`,
  ts = nowSec(),
  secret = SECRET,
) {
  const req = signedPolarRequest({ secret, eventId, body, timestampSec: ts });
  return handlePolarWebhook(deps(), req);
}
const ent = async (org: string) =>
  (
    await pg.query<{
      plan: string;
      state: string;
      max_sites: number;
      max_urls: number;
      history_days: number;
    }>(
      `select plan::text plan, state::text state, max_sites, max_urls, history_days from public.entitlements where org_id = $1`,
      [org],
    )
  ).rows[0];
const t = (min: number) => new Date(Date.UTC(2026, 11, 1, 12, min)).toISOString();

beforeAll(async () => {
  pg = await createDb();
  await seedTwoTenants(pg);
  db = { query: async (q, v) => ({ rows: (await pg.query(q, v as unknown[])).rows as never[] }) };
  await role('billing');
}, 60_000);
afterAll(() => role('super'));

describe('BIL webhook', () => {
  it('BIL-01 valid subscription.active for Growth grants 3 sites, 5,000 URLs, 90 days', async () => {
    const org = await newOrg();
    const r = await send(sub('subscription.active', { org }));
    expect(r.status).toBe(200);
    expect(await ent(org)).toEqual({
      plan: 'growth',
      state: 'active',
      max_sites: 3,
      max_urls: 5000,
      history_days: 90,
    });
    expect(PLAN_LIMITS.growth).toMatchObject({ sites: 3, urls: 5000, historyDays: 90 });
    expect(planForProduct(PRODUCTS, 'prod_g_year')).toBe('growth');
  });

  it('BIL-02 bad signature or altered payload returns 401 with no state change and nothing stored', async () => {
    const org = await newOrg();
    const body = sub('subscription.active', { org });
    const good = signedPolarRequest({
      secret: SECRET,
      eventId: 'evt_bad',
      body,
      timestampSec: nowSec(),
    });
    const altered = await handlePolarWebhook(deps(), {
      rawBody: good.rawBody.replace('prod_g', 'prod_sc'),
      headers: good.headers,
    });
    const wrong = signedPolarRequest({
      secret: 'whsec_' + Buffer.from('other-secret-xxxxxxxxxxxxxxxxxxxx').toString('base64'),
      eventId: 'evt_bad',
      body,
      timestampSec: nowSec(),
    });
    const wrongRes = await handlePolarWebhook(deps(), wrong);
    const none = await handlePolarWebhook(deps(), {
      rawBody: good.rawBody,
      headers: new Headers(),
    });
    expect([altered.status, wrongRes.status, none.status]).toEqual([401, 401, 401]);
    expect(JSON.stringify([altered, wrongRes, none])).not.toContain('prod_');
    expect(await ent(org)).toBeUndefined();
    expect(
      (await pg.query(`select 1 from public.webhook_events where id = 'evt_bad'`)).rows.length,
    ).toBe(0);
  });

  it('BIL-03 the same event id three times causes one state change', async () => {
    const org = await newOrg();
    const body = sub('subscription.active', { org, modified: t(1) });
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await send(body, 'evt_replay'));
    expect(results.map((r) => [r.status, r.body.result])).toEqual([
      [200, 'applied'],
      [200, 'duplicate'],
      [200, 'duplicate'],
    ]);
    expect(
      (await pg.query(`select 1 from public.webhook_events where id = 'evt_replay'`)).rows.length,
    ).toBe(1);
    // a replay cannot undo later state either
    await send(sub('subscription.revoked', { org, modified: t(10) }));
    await send(body, 'evt_replay');
    expect((await ent(org))!.state).toBe('restricted');
  });

  it('BIL-04 valid signature with a timestamp outside tolerance is rejected', async () => {
    const org = await newOrg();
    const r = await send(sub('subscription.active', { org }), 'evt_old', nowSec() - 3600);
    expect(r.status).toBe(401);
    expect(r.body.result).toBe('stale_timestamp');
    expect(await ent(org)).toBeUndefined();
  });

  it('BIL-05 final state follows modified_at, not arrival order', async () => {
    const org = await newOrg();
    await send(sub('subscription.updated', { org, modified: t(5) }));
    const late = await send(
      sub('subscription.created', { org, status: 'incomplete', modified: t(1) }),
    );
    expect(late.body.result).toBe('stale');
    expect((await ent(org))!.state).toBe('active');

    const org2 = await newOrg();
    await send(sub('subscription.canceled', { org: org2, modified: t(5), cancel: true }));
    await send(sub('subscription.active', { org: org2, modified: t(1) })); // old active after canceled
    const s = await pg.query<{ cancel_at_period_end: boolean }>(
      `select cancel_at_period_end from public.subscriptions where org_id = $1`,
      [org2],
    );
    expect(s.rows[0]!.cancel_at_period_end).toBe(true);

    const org3 = await newOrg();
    await send(sub('subscription.revoked', { org: org3, status: 'canceled', modified: t(9) }));
    await send(sub('subscription.active', { org: org3, modified: t(3) }));
    expect((await ent(org3))!.state).toBe('restricted');
  });

  it('BIL-07 downgrade keeps data, notifies, and pauses the newest excess sites only after the notice window', async () => {
    const org = await newOrg();
    await send(sub('subscription.active', { org, product: 'prod_sc', modified: t(1) }));
    await role('super');
    for (let i = 0; i < 4; i++) {
      await pg.query(
        `insert into public.sites (org_id, domain, status, created_at) values ($1, $2, 'verified', now() - ($3 || ' days')::interval)`,
        [org, `s${i}.example.com`, String(10 - i)],
      );
    }
    await role('billing');
    notices = [];
    await send(sub('subscription.updated', { org, product: 'prod_s', modified: t(20) }));
    expect(await ent(org)).toMatchObject({ plan: 'starter', max_sites: 1 });
    expect(notices.map((n) => n.reason)).toEqual(['downgraded']);
    await role('engine');
    expect(await enforceSiteLimits(db, new Date())).toEqual([]); // inside the 7-day notice
    const paused = await enforceSiteLimits(db, new Date(Date.now() + 8 * 86_400_000));
    await role('super');
    expect(paused.length).toBe(3);
    const all = await pg.query<{ domain: string; status: string }>(
      `select domain, status::text status from public.sites where org_id = $1 order by created_at`,
      [org],
    );
    expect(all.rows.map((r) => r.status)).toEqual(['verified', 'paused', 'paused', 'paused']); // oldest stays, nothing deleted
    await role('billing');
  });

  it('BIL-08 cancel keeps access, payment failure starts grace, order.paid recovers, revoke restricts', async () => {
    const org = await newOrg();
    notices = [];
    await send(sub('subscription.active', { org, modified: t(1) }));
    await send(sub('subscription.canceled', { org, modified: t(2), cancel: true }));
    expect((await ent(org))!.state).toBe('active');
    await send(
      sub('subscription.past_due', { org, status: 'past_due', modified: t(3), cancel: true }),
    );
    expect((await ent(org))!.state).toBe('grace');
    expect(notices.map((n) => n.template)).toEqual(['payment_failed']);
    await send({
      type: 'order.paid',
      data: {
        id: 'ord_1',
        subscription_id: `sub_${org.slice(0, 8)}`,
        customer: { external_id: org },
      },
    });
    expect((await ent(org))!.state).toBe('active');
    await send(sub('subscription.revoked', { org, status: 'canceled', modified: t(30) }));
    expect((await ent(org))!.state).toBe('restricted');
    expect(notices.at(-1)).toMatchObject({ template: 'access_restricted', reason: 'revoked' });
  });

  it('BIL-09 event for an unknown customer is quarantined in the ledger, alerts the operator, returns 200', async () => {
    alerts = [];
    const r = await send(
      sub('subscription.active', { org: randomUUID(), subId: 'sub_ghost' }),
      'evt_ghost',
    );
    expect(r.status).toBe(200);
    const row = await pg.query<{ status: string; error: string }>(
      `select status, error from public.webhook_events where id = 'evt_ghost'`,
    );
    expect(row.rows[0]).toEqual({ status: 'ignored', error: 'unknown_customer' });
    expect(alerts.length).toBe(1);
  });

  it('BIL-11 unknown product, audit-only and checkout events never change entitlements', async () => {
    const org = await newOrg();
    await send(sub('subscription.active', { org, product: 'prod_unknown' }));
    await send({
      type: 'checkout.updated',
      data: { id: 'c1', status: 'succeeded', customer: { external_id: org } },
    });
    await send({ type: 'order.refunded', data: { id: 'o1', customer: { external_id: org } } });
    expect(await ent(org)).toBeUndefined();
    expect(alerts.some((a) => a.includes('unknown product'))).toBe(true);
  });

  it('BIL-12 legacy Polar key scheme (UTF-8 of whsec_ string) also verifies', async () => {
    const org = await newOrg();
    const legacySecret = 'whsec_plainlegacysecret';
    const req = signedPolarRequest({
      secret: legacySecret,
      eventId: 'evt_legacy',
      body: sub('subscription.active', { org }),
      timestampSec: nowSec(),
      legacy: true,
    });
    const r = await handlePolarWebhook({ ...deps(), secrets: [legacySecret] }, req);
    expect(r.status).toBe(200);
    expect((await ent(org))!.plan).toBe('growth');
  });

  it('BIL-10 server-side limit: a second site on Starter is rejected even without the UI', async () => {
    await role('super');
    await expect(
      asUser(
        pg,
        USERS.a,
        `insert into public.sites (org_id, domain) values ('aaaaaaaa-1111-0000-0000-000000000001', 'second.example.com')`,
      ),
    ).rejects.toThrow(/plan_site_limit/);
    await role('billing');
  });
});

describe('SEC-30 webhook org resolution', () => {
  it('a known subscription stays with its org even if the payload names another org', async () => {
    const owner = await newOrg();
    const victim = await newOrg();
    const subId = `sub_${randomUUID()}`;
    await send(sub('subscription.active', { org: owner, subId }));
    const before = await ent(victim);
    await send(sub('subscription.revoked', { org: victim, subId, status: 'canceled' }));
    expect(await ent(victim)).toEqual(before);
    expect((await ent(owner))?.state).toBe('restricted');
  });
});

describe('BIL checkout authorisation and entitlement boundary', () => {
  const products = PRODUCTS;
  it('only an owner of the org can start checkout or open the portal; metadata carries the org', async () => {
    const polar = new FakePolarClient();
    const org = 'aaaaaaaa-1111-0000-0000-000000000001';
    const owner = { userId: USERS.a, role: 'owner' as const, orgId: org };
    const { url } = await startCheckout(
      { polar, products },
      { actor: owner, orgId: org, plan: 'growth', ip: '203.0.113.9' },
    );
    expect(url).toContain('polar.sh');
    expect(polar.checkouts[0]).toMatchObject({
      productId: 'prod_g',
      externalCustomerId: org,
      successUrl: `${brand.appUrl}/settings/billing?checkout=success`,
      metadata: { org_id: org, plan: 'growth' },
    });
    for (const bad of [
      { ...owner, role: 'admin' as const },
      { ...owner, role: 'member' as const },
      { ...owner, orgId: randomUUID() },
    ]) {
      await expect(
        startCheckout({ polar, products }, { actor: bad, orgId: org, plan: 'growth' }),
      ).rejects.toBeInstanceOf(BillingAuthError);
      await expect(
        openCustomerPortal({ polar }, { actor: bad, orgId: org }),
      ).rejects.toBeInstanceOf(BillingAuthError);
    }
    expect(polar.checkouts.length).toBe(1);
    expect((await openCustomerPortal({ polar }, { actor: owner, orgId: org })).url).toContain(
      'portal',
    );
    expect(await ent(org)).toMatchObject({ plan: 'starter' }); // checkout alone changes nothing
  });

  it('plan numbers match the SQL source of truth (D7)', async () => {
    const r = await pg.query<{ plan: string; s: number; u: number; d: number }>(
      `select p::text plan, (app.plan_limits(p)).max_sites s, (app.plan_limits(p)).max_urls u, (app.plan_limits(p)).history_days d from unnest(enum_range(null::plan_tier)) p`,
    );
    for (const x of r.rows)
      expect(PLAN_LIMITS[x.plan as keyof typeof PLAN_LIMITS]).toMatchObject({
        sites: x.s,
        urls: x.u,
        historyDays: x.d,
      });
  });

  it('only src/lib/billing and src/lib/db reference applyPlan/apply_plan/upsertSubscription', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (
          /\.(ts|tsx)$/.test(f) &&
          !p.includes(join('src', 'lib', 'billing')) &&
          !p.includes(join('src', 'lib', 'db'))
        ) {
          if (/\b(applyPlan|apply_plan|upsertSubscription)\b/.test(readFileSync(p, 'utf8')))
            offenders.push(p);
        }
      }
    };
    walk(join(__dirname, '..', '..', '..', 'src'));
    expect(offenders).toEqual([]);
  });
});
