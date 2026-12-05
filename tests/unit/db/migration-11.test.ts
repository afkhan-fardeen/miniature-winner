/** Migration 11: invites, rate limiter, public scan storage, extra-recipient guard, domain check, takeover path. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  ORG_A,
  ORG_B,
  SITE_A,
  SITE_B,
  USERS,
  asRole,
  asUser,
  createDb,
  errorOf,
  seedTwoTenants,
} from '../../db/harness';

let db: PGlite;
const FILE = '20260101000011_features_hardening.sql';
const NEW_USER = 'cccccccc-0000-0000-0000-000000000001';

beforeAll(async () => {
  db = await createDb();
  await seedTwoTenants(db);
  await db.exec(
    `insert into auth.users (id, email) values ('${NEW_USER}', 'New.Person@Example.test')`,
  );
}, 120_000);

const invite = (email: string, role = 'member', org = ORG_A, user: string = USERS.a) =>
  asUser<{ id: string; token: string }>(
    db,
    user,
    `select * from public.create_org_invite('${org}', '${email}', '${role}')`,
  );

describe('migration 11', () => {
  it('is idempotent', async () => {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, FILE), 'utf8'));
  });

  it('SEC-37 DB rate limiter allows max hits per window, per bucket, engine only', async () => {
    const hit = async (b: string) =>
      (
        await asRole<{ ok: boolean }>(
          db,
          'engine',
          `select public.rate_limit_hit('${b}', 3, 60) as ok`,
        )
      ).rows[0]!.ok;
    expect([await hit('login:x'), await hit('login:x'), await hit('login:x')]).toEqual([
      true,
      true,
      true,
    ]);
    expect(await hit('login:x')).toBe(false);
    expect(await hit('login:y')).toBe(true);
    expect(
      await errorOf(() => asUser(db, USERS.a, `select public.rate_limit_hit('a', 1, 1)`)),
    ).toMatch(/permission denied/);
    expect(
      await errorOf(() => asRole(db, 'engine', `select public.rate_limit_hit('a', 0, 1)`)),
    ).toMatch(/invalid rate limit/);
  });

  it('T16 public scans are engine-only, expire within 24 h and are purged', async () => {
    await asRole(
      db,
      'engine',
      `insert into public.public_scans (domain, ip_hash) values ('shop.example.com', '${'a'.repeat(64)}')`,
    );
    expect(await errorOf(() => asUser(db, USERS.a, `select * from public.public_scans`))).toMatch(
      /permission denied/,
    );
    expect(
      await errorOf(() =>
        asRole(
          db,
          'engine',
          `insert into public.public_scans (domain, ip_hash, expires_at) values ('s.example.com', '${'a'.repeat(64)}', now() + interval '3 days')`,
        ),
      ),
    ).toMatch(/violates check/);
    await db.exec(`update public.public_scans set expires_at = now() - interval '1 minute'`);
    const r = await asRole<{ r: { public_scans: number } }>(
      db,
      'engine',
      `select public.prune_ephemeral() as r`,
    );
    expect(r.rows[0]!.r.public_scans).toBe(1);
  });

  it('invites: admin invites, only the invited account accepts, token is single use', async () => {
    const inv = (await invite('New.Person@example.test', 'viewer')).rows[0]!;
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);
    // plaintext token is not stored
    const stored = await db.query<{ token_hash: string }>(
      `select token_hash from public.org_invites`,
    );
    expect(stored.rows[0]!.token_hash).not.toBe(inv.token);
    // someone else cannot accept
    expect(
      await errorOf(() => asUser(db, USERS.b, `select public.accept_org_invite('${inv.token}')`)),
    ).toMatch(/invitation is not valid/);
    expect(
      await errorOf(() =>
        asUser(db, NEW_USER, `select public.accept_org_invite('${'0'.repeat(64)}')`),
      ),
    ).toMatch(/invitation is not valid/);
    const prev = await asUser<{ org_name: string }>(
      db,
      NEW_USER,
      `select * from public.preview_org_invite('${inv.token}')`,
    );
    expect(prev.rows[0]!.org_name).toBe('Org A');
    expect(
      (await asUser(db, USERS.b, `select * from public.preview_org_invite('${inv.token}')`)).rows,
    ).toHaveLength(0);
    await asUser(db, NEW_USER, `select public.accept_org_invite('${inv.token}')`);
    const m = await db.query<{ role: string }>(
      `select role from public.org_members where org_id = '${ORG_A}' and user_id = '${NEW_USER}'`,
    );
    expect(m.rows[0]!.role).toBe('viewer');
    expect(
      await errorOf(() => asUser(db, NEW_USER, `select public.accept_org_invite('${inv.token}')`)),
    ).toMatch(/invitation is not valid/);
    const log = await db.query<{ action: string }>(
      `select action from public.audit_log where action like 'invite.%' order by id`,
    );
    expect(log.rows.map((r) => r.action)).toEqual(['invite.created', 'invite.accepted']);
  });

  it('invites: roles, members, duplicates, revoke, resend and expiry', async () => {
    expect(await errorOf(() => invite('x@example.test', 'owner'))).toMatch(
      /role cannot be invited/,
    );
    expect(await errorOf(() => invite('x@example.test', 'member', ORG_A, USERS.aMember))).toMatch(
      /not allowed/,
    );
    expect(await errorOf(() => invite('x@example.test', 'member', ORG_A, USERS.b))).toMatch(
      /not allowed/,
    );
    expect(await errorOf(() => invite('not-an-email'))).toMatch(/invalid email/);
    expect(await errorOf(() => invite('a@example.test'))).toMatch(/already a member/);
    const first = (await invite('p@example.test')).rows[0]!;
    const second = (await invite('p@example.test')).rows[0]!; // re-invite revokes the first
    const states = await db.query<{ status: string }>(
      `select status from public.org_invites where email = 'p@example.test' order by created_at, status`,
    );
    expect(states.rows.map((r) => r.status).sort()).toEqual(['pending', 'revoked']);
    expect(first.id).not.toBe(second.id);
    // resend: too soon
    expect(
      await errorOf(() =>
        asUser(db, USERS.a, `select * from public.resend_org_invite('${second.id}')`),
      ),
    ).toMatch(/resend limit/);
    await db.exec(
      `update public.org_invites set last_sent_at = now() - interval '2 minutes' where id = '${second.id}'`,
    );
    const re = (
      await asUser<{ token: string }>(
        db,
        USERS.a,
        `select * from public.resend_org_invite('${second.id}')`,
      )
    ).rows[0]!;
    expect(re.token).not.toBe(second.token);
    expect(
      (
        await asUser<{ ok: boolean }>(
          db,
          USERS.a,
          `select public.revoke_org_invite('${second.id}') as ok`,
        )
      ).rows[0]!.ok,
    ).toBe(true);
    // the old token no longer works for a matching account
    await db.exec(
      `insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-000000000002', 'p@example.test')`,
    );
    expect(
      await errorOf(() =>
        asUser(
          db,
          'cccccccc-0000-0000-0000-000000000002',
          `select public.accept_org_invite('${re.token}')`,
        ),
      ),
    ).toMatch(/invitation is not valid/);
    // expired
    const exp = (await invite('q@example.test')).rows[0]!;
    await db.exec(
      `update public.org_invites set expires_at = now() - interval '1 minute' where id = '${exp.id}'`,
    );
    await db.exec(
      `insert into auth.users (id, email) values ('cccccccc-0000-0000-0000-000000000003', 'q@example.test')`,
    );
    expect(
      await errorOf(() =>
        asUser(
          db,
          'cccccccc-0000-0000-0000-000000000003',
          `select public.accept_org_invite('${exp.token}')`,
        ),
      ),
    ).toMatch(/invitation is not valid/);
  });

  it('invites: RLS hides invites from non-admins and other orgs; direct member inserts are gone', async () => {
    expect(
      (await asUser(db, USERS.a, `select id from public.org_invites`)).rows.length,
    ).toBeGreaterThan(0);
    expect(
      (await asUser(db, USERS.aMember, `select id from public.org_invites`)).rows,
    ).toHaveLength(0);
    expect((await asUser(db, USERS.b, `select id from public.org_invites`)).rows).toHaveLength(0);
    expect(
      await errorOf(() => asUser(db, USERS.a, `select token_hash from public.org_invites`)),
    ).toMatch(/permission denied/);
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.a,
          `insert into public.org_members (org_id, user_id, role) values ('${ORG_A}', '${USERS.b}', 'member')`,
        ),
      ),
    ).toMatch(/permission denied/);
    expect(
      await errorOf(() => asUser(db, USERS.a, `update public.org_invites set role = 'admin'`)),
    ).toMatch(/permission denied/);
  });

  it('SEC-38 extra_recipients must be members or invited addresses', async () => {
    const set = (v: string) =>
      asUser(
        db,
        USERS.a,
        `insert into public.notification_prefs (org_id, extra_recipients) values ('${ORG_A}', '{${v}}')
         on conflict (org_id, site_id, user_id) do update set extra_recipients = excluded.extra_recipients`,
      );
    expect(await errorOf(() => set('victim@example.org'))).toMatch(/member or an invited/);
    await invite('colleague@example.test');
    await set('Colleague@Example.test, a@example.test');
    const r = await db.query<{ extra_recipients: string[] }>(
      `select extra_recipients from public.notification_prefs where org_id = '${ORG_A}'`,
    );
    expect(r.rows[0]!.extra_recipients.sort()).toEqual([
      'a@example.test',
      'colleague@example.test',
    ]);
  });

  it('SEC-43 sites.domain rejects internal suffixes and malformed names', async () => {
    for (const d of [
      'db.internal',
      'x.local',
      'a.test',
      'a..com',
      '-a.example.com',
      `${'a'.repeat(64)}.com`,
      '10.0.0.1',
      'foo.home.arpa',
    ]) {
      expect(
        await errorOf(() =>
          db.exec(`insert into public.sites (org_id, domain) values ('${ORG_A}', '${d}')`),
        ),
        d,
      ).toMatch(/violates check constraint/);
    }
    await db.exec(`insert into public.sites (org_id, domain) values ('${ORG_A}', 'fine-shop.com')`);
  });

  it('SEC-42 domain takeover: meta proof loses to a fresh holder, DNS proof wins and suspends the holder', async () => {
    await db.exec(`
      insert into public.site_verifications (site_id, org_id, method, token, status, last_checked_at)
      values ('${SITE_B}', '${ORG_B}', 'dns_txt', 'tok-old', 'verified', now());
      insert into public.sites (id, org_id, domain) values ('dddddddd-2222-0000-0000-000000000001', '${ORG_A}', 'shop-b.example.com');
    `);
    const mk = async (method: string) => {
      const v = await asUser<{ id: string }>(
        db,
        USERS.a,
        `select * from public.create_site_verification('dddddddd-2222-0000-0000-000000000001', '${method}')`,
      );
      return v.rows[0]!.id;
    };
    const meta = await mk('meta_tag');
    expect(
      (
        await asRole<{ ok: boolean }>(
          db,
          'engine',
          `select public.complete_site_verification('${meta}') as ok`,
        )
      ).rows[0]!.ok,
    ).toBe(false);
    const dns = await mk('dns_txt');
    expect(
      (
        await asRole<{ ok: boolean }>(
          db,
          'engine',
          `select public.complete_site_verification('${dns}') as ok`,
        )
      ).rows[0]!.ok,
    ).toBe(true);
    const s = await db.query<{ id: string; status: string }>(
      `select id, status::text status from public.sites where domain = 'shop-b.example.com' order by status`,
    );
    expect(s.rows.map((r) => r.status).sort()).toEqual(['suspended', 'verified']);
    const log = await db.query<{ action: string }>(
      `select action from public.audit_log where action like 'site.domain%'`,
    );
    expect(log.rows).toHaveLength(2);
    expect(SITE_A).toBeTruthy();
  });

  it('SEC-42 meta proof takes over a holder that has not re-verified for 7 days', async () => {
    await db.exec(`
      insert into public.sites (id, org_id, domain, status) values ('eeeeeeee-2222-0000-0000-000000000001', '${ORG_B}', 'stale.example.com', 'verified');
      insert into public.site_verifications (site_id, org_id, method, token, status, last_checked_at)
      values ('eeeeeeee-2222-0000-0000-000000000001', '${ORG_B}', 'dns_txt', 'tok-s', 'verified', now() - interval '8 days');
      insert into public.sites (id, org_id, domain) values ('eeeeeeee-2222-0000-0000-000000000002', '${ORG_A}', 'stale.example.com');
    `);
    const v = await asUser<{ id: string }>(
      db,
      USERS.a,
      `select * from public.create_site_verification('eeeeeeee-2222-0000-0000-000000000002', 'meta_tag')`,
    );
    const ok = await asRole<{ ok: boolean }>(
      db,
      'engine',
      `select public.complete_site_verification('${v.rows[0]!.id}') as ok`,
    );
    expect(ok.rows[0]!.ok).toBe(true);
  });
});
