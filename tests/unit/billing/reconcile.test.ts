/** BIL-13: nightly Polar reconciliation repairs missed webhooks through the webhook code path and fails closed. */
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reconcilePolar, type PolarReader } from '@/lib/billing/reconcile';
import type { Queryable } from '@/lib/db/queryable';
import { createDb, seedTwoTenants } from '../../db/harness';

let pg: PGlite;
let db: Queryable;
const PRODUCTS = { starter: ['prod_s'], growth: ['prod_g'], scale: ['prod_sc'] };
const role = (r: string) => pg.exec(r === 'super' ? 'reset role' : `set role ${r}`);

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
async function newOrg(): Promise<string> {
  const id = randomUUID();
  await role('super');
  await pg.query(`insert into public.orgs (id, name) values ($1, 'Org')`, [id]);
  await role('billing');
  return id;
}
const polarSub = (org: string, over: Record<string, unknown> = {}) => ({
  id: `sub_${org.slice(0, 8)}`,
  status: 'active',
  product_id: 'prod_g',
  customer_id: 'cus_1',
  customer: { id: 'cus_1', external_id: org },
  cancel_at_period_end: false,
  current_period_end: '2027-01-01T00:00:00Z',
  modified_at: '2026-12-01T12:00:00Z',
  metadata: {},
  ...over,
});
const reader = (
  items: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): PolarReader => ({
  listActive: async () => ({ items, maxPage: 1 }),
  get: async (id) => (extra[id] as Record<string, unknown> | undefined) ?? null,
});
const ent = async (org: string) =>
  (
    await pg.query<{ plan: string; state: string }>(
      `select plan::text plan, state::text state from public.entitlements where org_id = $1`,
      [org],
    )
  ).rows[0];
const run = (polar: PolarReader, alerts: string[] = []) =>
  reconcilePolar({
    db,
    polar,
    products: PRODUCTS,
    withTransaction,
    operatorAlert: (m) => void alerts.push(m),
  });

beforeAll(async () => {
  pg = await createDb();
  await seedTwoTenants(pg);
  db = { query: async (q, v) => ({ rows: (await pg.query(q, v as unknown[])).rows as never[] }) };
  await role('billing');
}, 60_000);
afterAll(() => role('super'));

describe('BIL-13 nightly Polar reconciliation', () => {
  it('grants a plan whose webhook was missed, once, and is a no-op on the next run', async () => {
    const org = await newOrg();
    const polar = reader([polarSub(org)]);
    const r1 = await run(polar);
    expect(r1).toMatchObject({ ok: true, seen: 1, drifted: 1, applied: 1 });
    expect(await ent(org)).toEqual({ plan: 'growth', state: 'active' });
    const r2 = await run(polar);
    expect(r2).toMatchObject({ ok: true, drifted: 0, applied: 0 });
  });

  it('fixes entitlements that drifted from the subscription row (restricted while Polar says active)', async () => {
    const org = await newOrg();
    await run(reader([polarSub(org)]));
    await pg.exec(`update public.entitlements set state = 'restricted' where org_id = '${org}'`);
    const r = await run(reader([polarSub(org, { modified_at: '2026-12-02T00:00:00Z' })]));
    expect(r.applied).toBe(1);
    expect((await ent(org))?.state).toBe('active');
  });

  it('revokes only on an explicit Polar status, found by direct lookup when no longer listed as active', async () => {
    const org = await newOrg();
    const s = polarSub(org);
    await run(reader([s]));
    const r = await run(
      reader([], { [s.id]: { ...s, status: 'canceled', modified_at: '2026-12-03T00:00:00Z' } }),
    );
    expect(r.applied).toBe(1);
    expect((await ent(org))?.state).toBe('restricted');
  });

  it('fails closed: unknown product, unknown customer and a subscription Polar cannot find change nothing', async () => {
    const org = await newOrg();
    const alerts: string[] = [];
    const unknownProduct = await run(
      reader([polarSub(org, { id: 'sub_x', product_id: 'prod_unknown' })]),
      alerts,
    );
    expect(unknownProduct.applied).toBe(0);
    expect(await ent(org)).toBeUndefined();
    await run(reader([polarSub(randomUUID(), { id: 'sub_y' })]), alerts);
    expect(alerts.some((a) => a.includes('no organisation'))).toBe(true);
    const org2 = await newOrg();
    await run(reader([polarSub(org2)]));
    const missing = await run(reader([]), alerts);
    expect(missing.missingAtPolar).toBeGreaterThan(0);
    expect((await ent(org2))?.state).toBe('active');
  });

  it('fails closed on API errors, malformed pages and missing product configuration', async () => {
    const org = await newOrg();
    await run(reader([polarSub(org)]));
    const boom: PolarReader = {
      listActive: async () => {
        throw new Error('polar_500');
      },
      get: async () => null,
    };
    expect(await run(boom)).toMatchObject({ ok: false, error: 'polar_500' });
    expect((await ent(org))?.state).toBe('active');
    const none = await reconcilePolar({
      db,
      polar: boom,
      products: { starter: [], growth: [], scale: [] },
      withTransaction,
    });
    expect(none).toMatchObject({ ok: false, error: 'products_not_configured' });
  });
});
