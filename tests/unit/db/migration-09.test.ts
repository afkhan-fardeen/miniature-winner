/** Migration 9: applies cleanly after 1-8 (the harness applies all in order), is idempotent, and keeps tenant isolation. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  ORG_A,
  ORG_B,
  USERS,
  asRole,
  asUser,
  createDb,
  errorOf,
  migrationFiles,
  seedTwoTenants,
} from '../../db/harness';

let db: PGlite;
const FILE = '20260101000009_integration_gaps.sql';

beforeAll(async () => {
  db = await createDb();
  await seedTwoTenants(db);
}, 120_000);

describe('migration 9', () => {
  it('is the ninth file and sorts after 1-8', () => {
    const f = migrationFiles();
    expect(f.indexOf(FILE)).toBe(8);
    expect(f.length).toBeGreaterThanOrEqual(9);
  });

  it('is idempotent (second run is a no-op)', async () => {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, FILE), 'utf8'));
    const r = await db.query<{ n: number }>(
      `select count(*)::int n from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'alert_status'`,
    );
    expect(r.rows[0]!.n).toBe(9);
  });

  it('adds the alert_status values', async () => {
    await db.exec(
      `insert into public.alerts_outbox (org_id, channel, kind, dedupe_key, status) values ('${ORG_A}', 'email', 'system', 'm9-bounced', 'bounced')`,
    );
  });

  it('email_suppressions is engine-only', async () => {
    await asRole(
      db,
      'engine',
      `insert into public.email_suppressions (email, reason, source) values ('x@example.test', 'bounce', 'test')`,
    );
    expect(
      (await asRole(db, 'engine', `select email from public.email_suppressions`)).rows,
    ).toHaveLength(1);
    expect(
      await errorOf(() => asUser(db, USERS.a, `select email from public.email_suppressions`)),
    ).toMatch(/permission denied/);
    expect(
      await errorOf(() => asRole(db, 'billing', `select email from public.email_suppressions`)),
    ).toMatch(/permission denied/);
    expect(
      await errorOf(() =>
        asRole(
          db,
          'engine',
          `insert into public.email_suppressions (email, reason) values ('Upper@Example.test', 'bounce')`,
        ),
      ),
    ).toMatch(/check/);
  });

  it('stamps and clears grace_until and expires grace periods', async () => {
    await asRole(
      db,
      'billing',
      `select public.apply_plan('${ORG_A}', 'starter', 'sub_a', 'grace')`,
    );
    const g = await db.query<{ g: string | null }>(
      `select grace_until::text g from public.entitlements where org_id = '${ORG_A}'`,
    );
    expect(g.rows[0]!.g).not.toBeNull();
    expect((await asRole(db, 'engine', `select public.expire_grace_periods() n`)).rows[0]).toEqual({
      n: 0,
    });
    await db.exec(
      `update public.entitlements set grace_until = now() - interval '1 minute' where org_id = '${ORG_A}'`,
    );
    expect((await asRole(db, 'engine', `select public.expire_grace_periods() n`)).rows[0]).toEqual({
      n: 1,
    });
    await asRole(
      db,
      'billing',
      `select public.apply_plan('${ORG_A}', 'starter', 'sub_a', 'active')`,
    );
    const c = await db.query<{ g: string | null; s: string }>(
      `select grace_until::text g, state::text s from public.entitlements where org_id = '${ORG_A}'`,
    );
    expect(c.rows[0]).toEqual({ g: null, s: 'active' });
    expect(
      await errorOf(() => asUser(db, USERS.a, `select public.expire_grace_periods()`)),
    ).toMatch(/permission denied/);
  });

  it('lookup_member_emails is engine-only and members-only', async () => {
    const r = await asRole(
      db,
      'engine',
      `select * from public.lookup_member_emails(array['${USERS.a}','${USERS.b}']::uuid[])`,
    );
    expect(r.rows).toHaveLength(2);
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.a,
          `select * from public.lookup_member_emails(array['${USERS.b}']::uuid[])`,
        ),
      ),
    ).toMatch(/permission denied/);
  });

  it('new verification tokens last 14 days', async () => {
    const d = await db.query<{ def: string }>(
      `select pg_get_expr(adbin, adrelid) def from pg_attrdef where adrelid = 'public.site_verifications'::regclass and adnum = (select attnum from pg_attribute where attrelid = 'public.site_verifications'::regclass and attname = 'expires_at')`,
    );
    expect(d.rows[0]!.def).toContain('14 days');
  });

  it('RLS tenant isolation still holds', async () => {
    const e = await asUser(db, USERS.a, `select org_id::text o from public.entitlements`);
    expect(e.rows.map((x) => x.o)).toEqual([ORG_A]);
    const a = await asUser(db, USERS.b, `select org_id::text o from public.alerts_outbox`);
    expect(a.rows.every((x) => x.o === ORG_B)).toBe(true);
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.a,
          `update public.entitlements set grace_until = now() where org_id = '${ORG_A}'`,
        ),
      ),
    ).toMatch(/permission denied/);
  });
});
