/** SEC-29..SEC-34: review hardening (docs/security-review.md). */
import { brand, hostOfUrl } from '@/config/brand';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { allowVerificationCheck, isSiteHostForbidden } from '@/lib/security';
import { isAuthorizedCron } from '@/lib/auth/cron';
import { safeNext } from '@/lib/auth/redirect';
import {
  MIGRATIONS_DIR,
  ORG_A,
  SITE_A,
  USERS,
  asRole,
  asUser,
  createDb,
  errorOf,
  seedTwoTenants,
} from '../../db/harness';

describe('SEC-29 verification check rate limit', () => {
  it('allows 12 checks per site per hour, then blocks, per site', () => {
    const t = 1_000_000;
    for (let i = 0; i < 12; i++) expect(allowVerificationCheck('site-x', t + i)).toBe(true);
    expect(allowVerificationCheck('site-x', t + 13)).toBe(false);
    expect(allowVerificationCheck('site-y', t + 13)).toBe(true);
    expect(allowVerificationCheck('site-x', t + 3_700_000)).toBe(true);
  });
});

describe('SEC-35 site host deny-list', () => {
  const env = {
    NEXT_PUBLIC_APP_URL: brand.appUrl,
    NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
    KLYROO_HOST_DENYLIST: 'victim.example.com',
  };
  it('refuses our own hosts, Supabase and configured abuse hosts (and subdomains)', () => {
    for (const h of [
      hostOfUrl(brand.appUrl),
      'abc.supabase.co',
      'x.victim.example.com',
      hostOfUrl(brand.parentUrl),
    ])
      expect(isSiteHostForbidden(h, env)).toBe(true);
    expect(isSiteHostForbidden('mystore.myshopify.com', env)).toBe(false);
  });
});

describe('internal route auth and redirects', () => {
  it('fails closed when the secret is missing or empty, and rejects wrong bearer values', () => {
    expect(isAuthorizedCron('Bearer ', '')).toBe(false);
    expect(isAuthorizedCron('Bearer x', undefined)).toBe(false);
    expect(isAuthorizedCron('Bearer wrong', 'right')).toBe(false);
    expect(isAuthorizedCron('Bearer right', 'right')).toBe(true);
  });
  it('safeNext blocks open redirects', () => {
    for (const n of [
      '//evil.com',
      'https://evil.com',
      '/\\evil.com',
      '/%0d%0a//x',
      'javascript:alert(1)',
    ])
      expect(safeNext(n === '/%0d%0a//x' ? '/\r\n//x' : n)).toBe('/sites');
  });
});

describe('migration 10 (SEC-31, SEC-32, SEC-33)', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createDb();
    await seedTwoTenants(db);
  }, 120_000);

  it('is idempotent', async () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '20260101000010_security_hardening.sql'), 'utf8');
    await db.exec(sql);
  });

  it('SEC-31 a user cannot forge acknowledged_by', async () => {
    const r = await db.query<{ id: string }>(
      `insert into public.issues (org_id, site_id, issue_type, severity, status, fingerprint, title)
       values ('${ORG_A}', '${SITE_A}', 'url_broken', 'critical', 'open', 'fp:sec31', 't') returning id`,
    );
    const id = r.rows[0]!.id;
    await asUser(
      db,
      USERS.aMember,
      `update public.issues set status = 'acknowledged', acknowledged_by = '${USERS.b}' where id = '${id}'`,
    );
    const row = await db.query<{ acknowledged_by: string }>(
      `select acknowledged_by from public.issues where id = '${id}'`,
    );
    expect(row.rows[0]!.acknowledged_by).toBe(USERS.aMember);
    await asUser(
      db,
      USERS.aMember,
      `update public.issues set ignored_until = now(), acknowledged_by = '${USERS.b}' where id = '${id}'`,
    );
    const again = await db.query<{ acknowledged_by: string }>(
      `select acknowledged_by from public.issues where id = '${id}'`,
    );
    expect(again.rows[0]!.acknowledged_by).toBe(USERS.aMember);
  });

  it('SEC-32 engine cannot write Polar ledger rows but can write Resend rows', async () => {
    await db.exec(
      `insert into public.webhook_events (id, provider, type) values ('p1', 'polar', 'subscription.active')`,
    );
    const upd = await asRole(
      db,
      'engine',
      `update public.webhook_events set status = 'processed' where id = 'p1'`,
    );
    expect(upd.affectedRows).toBe(0);
    expect(
      await errorOf(() =>
        asRole(
          db,
          'engine',
          `insert into public.webhook_events (id, provider, type) values ('p2', 'polar', 't')`,
        ),
      ),
    ).toMatch(/row-level security/);
    await asRole(
      db,
      'engine',
      `insert into public.webhook_events (id, provider, type) values ('r1', 'resend', 't')`,
    );
  });

  it('SEC-33 anon cannot execute any function in public or app', async () => {
    const r = await db.query<{ n: number }>(
      `select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where s.nspname in ('public','app') and p.prokind = 'f'
          and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(r.rows[0]!.n).toBe(0);
  });
});
