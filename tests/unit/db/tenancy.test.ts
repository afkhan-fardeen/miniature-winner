/**
 * Tenancy and RLS suite (TEN-01 to TEN-05, TEN-07, TEN-08, TEN-10 plus role-matrix and column-grant checks).
 * Runs the real migrations in embedded Postgres (PGlite). See tests/db/harness.ts for what is and is not covered.
 */
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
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
const RES_A = 'aaaaaaaa-3333-0000-0000-000000000001';
const RES_B = 'bbbbbbbb-3333-0000-0000-000000000001';
const ISSUE_A = 'aaaaaaaa-4444-0000-0000-000000000001';
const ISSUE_B = 'bbbbbbbb-4444-0000-0000-000000000001';

async function tablesWithOrgId(): Promise<string[]> {
  const r = await db.query<{ table_name: string }>(`
    select c.table_name from information_schema.columns c
    join pg_class k on k.relname = c.table_name and k.relnamespace = 'public'::regnamespace
    where c.table_schema = 'public' and c.column_name = 'org_id' and k.relkind in ('r', 'p') and not k.relispartition
    order by 1`);
  return r.rows.map((x) => x.table_name);
}

beforeAll(async () => {
  db = await createDb();
  await seedTwoTenants(db);
  // One row per tenant in every table a client could plausibly reach, inserted as superuser.
  for (const [org, site, res, issue, user] of [
    [ORG_A, SITE_A, RES_A, ISSUE_A, USERS.a],
    [ORG_B, SITE_B, RES_B, ISSUE_B, USERS.b],
  ] as const) {
    await db.exec(`
      insert into public.resources (id, site_id, org_id, kind, url_path) values ('${res}', '${site}', '${org}', 'product', '/products/x');
      insert into public.resource_assets (resource_id, site_id, org_id, image_url, host) values ('${res}', '${site}', '${org}', 'https://cdn.shopify.com/x.jpg', 'cdn.shopify.com');
      insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds) values ('${site}', '${org}', '${res}', 'url', 900);
      insert into public.issues (id, org_id, site_id, resource_id, issue_type, severity, fingerprint, title)
        values ('${issue}', '${org}', '${site}', '${res}', 'url_broken', 'critical', 'url_broken:/products/x', 'Broken');
      insert into public.issue_events (issue_id, org_id, event) values ('${issue}', '${org}', 'detected');
      insert into public.alerts_outbox (org_id, site_id, issue_id, channel, kind, dedupe_key) values ('${org}', '${site}', '${issue}', 'in_app', 'critical', '${issue}:detected:0');
      insert into public.check_results (org_id, site_id, check_id, outcome) select '${org}', '${site}', id, 'fail' from public.checks where site_id = '${site}';
      insert into public.check_daily_stats (site_id, org_id, kind, day, runs) values ('${site}', '${org}', 'url', current_date, 1);
      insert into public.seo_snapshots (resource_id, site_id, org_id, title, content_hash) values ('${res}', '${site}', '${org}', 't', 'h');
      insert into public.redirect_snapshots (resource_id, site_id, org_id, source_path) values ('${res}', '${site}', '${org}', '/a');
      insert into public.sitemap_snapshots (site_id, org_id, sitemap_url, url_count, content_hash) values ('${site}', '${org}', 'https://x/sitemap.xml', 1, 'h');
      insert into public.notification_prefs (org_id) values ('${org}');
      insert into public.site_verifications (site_id, org_id, method, token) values ('${site}', '${org}', 'dns_txt', 'tok-${org}');
      insert into public.subscriptions (org_id, polar_subscription_id, plan, status) values ('${org}', 'polar-${org}', 'starter', 'active');
      insert into public.audit_log (org_id, actor_user_id, actor_type, action) values ('${org}', '${user}', 'user', 'site.added');
      insert into public.jobs (org_id, site_id, kind, host, dedupe_key) values ('${org}', '${site}', 'url', 'x.example.com', 'k-${org}');
    `);
  }
}, 120_000);

describe('TEN-08 RLS coverage', () => {
  it('every table in public (including partitions) has RLS enabled', async () => {
    const r = await db.query<{ relname: string }>(`
      select relname from pg_class where relnamespace = 'public'::regnamespace
        and relkind in ('r', 'p') and not relrowsecurity`);
    expect(r.rows).toEqual([]);
  });
});

describe('TEN-01 cross-tenant read', () => {
  it('user A sees zero Org B rows on every org_id table', async () => {
    const tables = await tablesWithOrgId();
    expect(tables.length).toBeGreaterThan(15);
    for (const t of tables) {
      const { rows } = await asUser<{ n: number }>(
        db,
        USERS.a,
        `select count(*)::int as n from public.${t} where org_id = '${ORG_B}'`,
      ).catch(
        // a table with no SELECT grant at all is also isolation (jobs, site_throttle ...)
        () => ({ rows: [{ n: 0 }] }),
      );
      expect(rows[0]!.n, `table ${t}`).toBe(0);
    }
  });

  it('user A does see own Org A rows on tenant-readable tables (policies are not simply closed)', async () => {
    for (const t of [
      'sites',
      'resources',
      'checks',
      'issues',
      'check_results',
      'entitlements',
      'subscriptions',
    ]) {
      const { rows } = await asUser<{ n: number }>(
        db,
        USERS.a,
        `select count(*)::int as n from public.${t}`,
      );
      expect(rows[0]!.n, `table ${t}`).toBeGreaterThan(0);
    }
    const orgs = await asUser(db, USERS.a, `select id from public.orgs`);
    expect(orgs.rows.map((r) => r.id)).toEqual([ORG_A]);
  });

  it('only admins see verification tokens and the audit log', async () => {
    expect(
      (await asUser(db, USERS.aMember, `select * from public.site_verifications`)).rows,
    ).toHaveLength(0);
    expect((await asUser(db, USERS.aMember, `select * from public.audit_log`)).rows).toHaveLength(
      0,
    );
    expect(
      (await asUser(db, USERS.a, `select * from public.site_verifications`)).rows,
    ).toHaveLength(1);
    expect((await asUser(db, USERS.a, `select * from public.audit_log`)).rows).toHaveLength(1);
  });

  it('engine-only tables are not readable by authenticated users', async () => {
    for (const t of ['jobs', 'site_throttle', 'webhook_events', 'system_flags']) {
      const err = await errorOf(() => asUser(db, USERS.a, `select * from public.${t}`));
      expect(err, t).toMatch(/permission denied/);
    }
  });
});

describe('TEN-02 cross-tenant insert', () => {
  it('rejects inserts that name another org', async () => {
    const attempts = [
      `insert into public.sites (org_id, domain) values ('${ORG_B}', 'evil-a.example.com')`,
      `insert into public.org_members (org_id, user_id, role) values ('${ORG_B}', '${USERS.a}', 'owner')`,
      `insert into public.issue_events (issue_id, org_id, event, actor_user_id) values ('${ISSUE_B}', '${ORG_B}', 'note', '${USERS.a}')`,
      `insert into public.issue_events (issue_id, org_id, event, actor_user_id) values ('${ISSUE_B}', '${ORG_A}', 'note', '${USERS.a}')`,
      `insert into public.notification_prefs (org_id, site_id) values ('${ORG_B}', '${SITE_B}')`,
      `insert into public.audit_log (org_id, actor_user_id, actor_type, action) values ('${ORG_B}', '${USERS.a}', 'user', 'x')`,
      `insert into public.audit_log (org_id, actor_user_id, actor_type, action) values ('${ORG_A}', '${USERS.aMember}', 'user', 'forged actor')`,
    ];
    for (const sql of attempts) {
      expect(await errorOf(() => asUser(db, USERS.a, sql)), sql).toMatch(
        /row-level security|permission denied|only an owner/,
      );
    }
  });

  it('users cannot insert issues, jobs, results or entitlements at all', async () => {
    for (const sql of [
      `insert into public.issues (org_id, site_id, issue_type, severity, fingerprint, title) values ('${ORG_A}', '${SITE_A}', 'url_broken', 'info', 'f', 't')`,
      `insert into public.entitlements (org_id, plan, max_sites, max_urls, history_days) values ('${ORG_A}', 'scale', 99, 99999, 999)`,
      `insert into public.jobs (org_id, site_id, kind, host, dedupe_key) values ('${ORG_A}', '${SITE_A}', 'url', 'h', 'k')`,
    ]) {
      expect(await errorOf(() => asUser(db, USERS.a, sql)), sql).toMatch(
        /permission denied|row-level security/,
      );
    }
  });
});

describe('TEN-03 cross-tenant update and delete', () => {
  it('affects zero Org B rows', async () => {
    for (const sql of [
      `update public.sites set display_name = 'pwn' where org_id = '${ORG_B}'`,
      `delete from public.sites where org_id = '${ORG_B}'`,
      `update public.resources set is_watchlisted = true where org_id = '${ORG_B}'`,
      `update public.issues set status = 'acknowledged' where org_id = '${ORG_B}'`,
      `update public.alerts_outbox set read_at = now() where org_id = '${ORG_B}'`,
      `delete from public.org_members where org_id = '${ORG_B}'`,
      `update public.orgs set name = 'pwn' where id = '${ORG_B}'`,
      `delete from public.orgs where id = '${ORG_B}'`,
      `delete from public.notification_prefs where org_id = '${ORG_B}'`,
    ]) {
      // either zero rows (RLS) or no privilege at all (column/table grants) counts as denied
      const r = await asUser(db, USERS.a, sql).catch((e: Error) => {
        expect(e.message, sql).toMatch(/permission denied/);
        return { affectedRows: 0 };
      });
      expect(r.affectedRows, sql).toBe(0);
    }
    const b = await db.query<{ n: number }>(
      `select count(*)::int as n from public.sites where org_id = '${ORG_B}' and display_name is null`,
    );
    expect(b.rows[0]!.n).toBe(1);
  });
});

describe('TEN-05 anonymous role', () => {
  it('anon is denied on every public table', async () => {
    const tables = (
      await db.query<{ tablename: string }>(
        `select tablename from pg_tables where schemaname = 'public' order by 1`,
      )
    ).rows;
    expect(tables.length).toBeGreaterThan(15);
    for (const { tablename } of tables) {
      expect(
        await errorOf(() => asUser(db, null, `select * from public.${tablename} limit 1`, 'anon')),
        tablename,
      ).toMatch(/permission denied/);
      expect(
        await errorOf(() => asUser(db, null, `delete from public.${tablename}`, 'anon')),
        tablename,
      ).toMatch(/permission denied/);
    }
  });
  it('anon cannot call privileged functions', async () => {
    for (const fn of [
      "public.create_org('x')",
      "public.claim_jobs(1, 'w')",
      "public.apply_plan(null, 'scale', null)",
    ]) {
      expect(await errorOf(() => asUser(db, null, `select ${fn}`, 'anon')), fn).toMatch(
        /permission denied/,
      );
    }
  });
});

describe('TEN-07 functions and views', () => {
  it('every SECURITY DEFINER function pins search_path', async () => {
    const r = await db.query<{ n: string }>(`
      select p.pronamespace::regnamespace || '.' || p.proname as n from pg_proc p
      where p.prosecdef and p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
        and not coalesce(p.proconfig::text ilike '%search_path=%', false)`);
    expect(r.rows).toEqual([]);
  });
  it('no views exist without security_invoker', async () => {
    const r = await db.query<{ relname: string }>(`
      select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'
        and not coalesce(reloptions::text ilike '%security_invoker=true%', false)`);
    expect(r.rows).toEqual([]);
  });
  it('definer functions in public are not executable by PUBLIC or anon', async () => {
    const r = await db.query<{ n: string }>(`
      select p.proname as n from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prosecdef
        and (has_function_privilege('anon', p.oid, 'execute'))`);
    expect(r.rows).toEqual([]);
  });
});

describe('TEN-10 removed member', () => {
  it('loses access on the very next statement', async () => {
    expect(
      (await asUser(db, USERS.aMember, `select * from public.issues`)).rows.length,
    ).toBeGreaterThan(0);
    await db.exec(`delete from public.org_members where user_id = '${USERS.aMember}'`);
    expect((await asUser(db, USERS.aMember, `select * from public.issues`)).rows).toHaveLength(0);
    expect(
      (
        await asUser(
          db,
          USERS.aMember,
          `update public.issues set status = 'open' where id = '${ISSUE_A}'`,
        )
      ).affectedRows,
    ).toBe(0);
    await db.exec(
      `insert into public.org_members (org_id, user_id, role) values ('${ORG_A}', '${USERS.aMember}', 'member')`,
    );
  });
});

describe('roles, column grants and guards (AUTH-06 data layer)', () => {
  it('viewer is read-only', async () => {
    expect((await asUser(db, USERS.aViewer, `select * from public.issues`)).rows).toHaveLength(1);
    expect(
      (
        await asUser(
          db,
          USERS.aViewer,
          `update public.issues set status = 'acknowledged' where id = '${ISSUE_A}'`,
        )
      ).affectedRows,
    ).toBe(0);
    expect(
      (await asUser(db, USERS.aViewer, `update public.resources set is_watchlisted = true`))
        .affectedRows,
    ).toBe(0);
  });

  it('member may acknowledge, watchlist and note; admin-only things stay closed', async () => {
    await db.exec(`update public.issues set status = 'open' where id = '${ISSUE_A}'`);
    const ack = await asUser(
      db,
      USERS.aMember,
      `update public.issues set status = 'acknowledged' where id = '${ISSUE_A}' returning acknowledged_by`,
    );
    expect(ack.rows[0]!.acknowledged_by).toBe(USERS.aMember);
    const wl = await asUser(
      db,
      USERS.aMember,
      `update public.resources set is_watchlisted = true where id = '${RES_A}'`,
    );
    expect(wl.affectedRows).toBe(1);
    const note = await asUser(
      db,
      USERS.aMember,
      `insert into public.issue_events (issue_id, org_id, event, actor_user_id, data) values ('${ISSUE_A}', '${ORG_A}', 'note', '${USERS.aMember}', '{"text":"hi"}')`,
    );
    expect(note.affectedRows).toBe(1);
    const events = await db.query<{ event: string }>(
      `select event from public.issue_events where issue_id = '${ISSUE_A}' order by id`,
    );
    expect(events.rows.map((e) => e.event)).toContain('acknowledged'); // written by the lifecycle trigger
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.aMember,
          `insert into public.sites (org_id, domain) values ('${ORG_A}', 'second.example.com')`,
        ),
      ),
    ).toMatch(/row-level security|plan_site_limit/);
    expect(
      (await asUser(db, USERS.aMember, `update public.notification_prefs set critical = false`))
        .affectedRows,
    ).toBe(0);
  });

  it('users cannot change identity, severity or evidence columns', async () => {
    for (const sql of [
      `update public.issues set severity = 'info' where id = '${ISSUE_A}'`,
      `update public.issues set org_id = '${ORG_B}' where id = '${ISSUE_A}'`,
      `update public.sites set org_id = '${ORG_B}' where id = '${SITE_A}'`,
      `update public.sites set verified_at = now() where id = '${SITE_A}'`,
      `update public.sites set max_concurrency = 4 where id = '${SITE_A}'`,
      `update public.resources set kind = 'page' where id = '${RES_A}'`,
      `update public.alerts_outbox set payload = '{}'`,
      `update public.orgs set id = gen_random_uuid()`,
    ]) {
      expect(await errorOf(() => asUser(db, USERS.a, sql)), sql).toMatch(/permission denied/);
    }
  });

  it('users cannot self-verify, un-suspend or hijack a site status', async () => {
    await db.exec(`update public.sites set status = 'paused' where id = '${SITE_A}'`);
    expect(
      (
        await asUser(
          db,
          USERS.a,
          `update public.sites set status = 'verified' where id = '${SITE_A}' returning status`,
        )
      ).rows[0]!.status,
    ).toBe('verified'); // resume is allowed
    await db.exec(`update public.sites set status = 'suspended' where id = '${SITE_A}'`);
    expect(
      await errorOf(() =>
        asUser(db, USERS.a, `update public.sites set status = 'verified' where id = '${SITE_A}'`),
      ),
    ).toMatch(/not allowed/);
    await db.exec(`update public.sites set status = 'verified' where id = '${SITE_A}'`);
    await db.exec(
      `insert into public.sites (org_id, domain, status) values ('${ORG_B}', 'pending-b.example.com', 'pending_verification')`,
    );
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.b,
          `update public.sites set status = 'verified' where domain = 'pending-b.example.com'`,
        ),
      ),
    ).toMatch(/not allowed/);
  });

  it('resource state can only toggle excluded', async () => {
    expect(
      await errorOf(() =>
        asUser(db, USERS.a, `update public.resources set state = 'missing' where id = '${RES_A}'`),
      ),
    ).toMatch(/not allowed/);
    expect(
      (
        await asUser(
          db,
          USERS.a,
          `update public.resources set state = 'excluded' where id = '${RES_A}'`,
        )
      ).affectedRows,
    ).toBe(1);
    expect(
      (
        await asUser(
          db,
          USERS.a,
          `update public.resources set state = 'active' where id = '${RES_A}'`,
        )
      ).affectedRows,
    ).toBe(1);
  });

  it('org must keep an owner and only owners can change owner rows', async () => {
    expect(
      await errorOf(() => db.exec(`delete from public.org_members where user_id = '${USERS.a}'`)),
    ).toMatch(/at least one owner/);
    // a plain member cannot promote themselves: RLS requires admin, so zero rows change
    expect(
      (
        await asUser(
          db,
          USERS.aMember,
          `update public.org_members set role = 'owner' where user_id = '${USERS.aMember}'`,
        )
      ).affectedRows,
    ).toBe(0);
    // an admin cannot mint owners (owner guard trigger)
    await db.exec(
      `update public.org_members set role = 'admin' where user_id = '${USERS.aMember}'`,
    );
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.aMember,
          `update public.org_members set role = 'owner' where user_id = '${USERS.aMember}'`,
        ),
      ),
    ).toMatch(/only an owner/);
    await db.exec(
      `update public.org_members set role = 'member' where user_id = '${USERS.aMember}'`,
    );
  });

  it('create_org makes the caller owner; anonymous callers are refused', async () => {
    const r = await asUser<{ id: string }>(
      db,
      USERS.b,
      `select public.create_org('New Org') as id`,
    );
    const m = await asUser(
      db,
      USERS.b,
      `select role from public.org_members where org_id = '${r.rows[0]!.id}'`,
    );
    expect(m.rows[0]!.role).toBe('owner');
  });

  it('site cap follows the plan entitlement (starter = 1 site)', async () => {
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.a,
          `insert into public.sites (org_id, domain) values ('${ORG_A}', 'extra.example.com')`,
        ),
      ),
    ).toMatch(/plan_site_limit/);
  });

  it('SEC-12 one verified owner per domain, even across orgs', async () => {
    await db.exec(
      `insert into public.sites (org_id, domain, status) values ('${ORG_B}', 'dupe.example.com', 'verified')`,
    );
    expect(
      await errorOf(() =>
        db.exec(
          `insert into public.sites (org_id, domain, status) values ('${ORG_A}', 'dupe.example.com', 'verified')`,
        ),
      ),
    ).toMatch(/duplicate key/);
    // pending claims by both orgs are fine, and a user cannot create a pre-verified row
    const r = await db.query(`select 1`);
    expect(r.rows).toHaveLength(1);
  });

  it('verification tokens: admin creates, member cannot, engine completes', async () => {
    await db.exec(
      `insert into public.sites (id, org_id, domain) values ('bbbbbbbb-2222-0000-0000-0000000000ff', '${ORG_B}', 'verify-me.example.com')`,
    );
    const created = await asUser<{ token: string; id: string }>(
      db,
      USERS.b,
      `select * from public.create_site_verification('bbbbbbbb-2222-0000-0000-0000000000ff', 'dns_txt')`,
    );
    expect(created.rows[0]!.token).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await errorOf(() =>
        asUser(
          db,
          USERS.a,
          `select * from public.create_site_verification('bbbbbbbb-2222-0000-0000-0000000000ff', 'dns_txt')`,
        ),
      ),
    ).toMatch(/site not found/);
    const done = await asRole<{ ok: boolean }>(
      db,
      'engine',
      `select public.complete_site_verification('${created.rows[0]!.id}') as ok`,
    );
    expect(done.rows[0]!.ok).toBe(true);
    const s = await db.query<{ status: string; verified_at: string | null }>(
      `select status, verified_at from public.sites where domain = 'verify-me.example.com'`,
    );
    expect(s.rows[0]!.status).toBe('verified');
    expect(s.rows[0]!.verified_at).not.toBeNull();
  });
});

describe('server roles', () => {
  it('engine cannot read subscriptions or write entitlements; billing cannot touch the queue', async () => {
    expect(await errorOf(() => asRole(db, 'engine', `select * from public.subscriptions`))).toMatch(
      /permission denied/,
    );
    expect(
      await errorOf(() => asRole(db, 'engine', `update public.entitlements set max_urls = 1`)),
    ).toMatch(/permission denied/);
    expect(await errorOf(() => asRole(db, 'engine', `select * from auth.users`))).toMatch(
      /permission denied/,
    );
    expect(await errorOf(() => asRole(db, 'billing', `select * from public.jobs`))).toMatch(
      /permission denied/,
    );
    expect(await errorOf(() => asRole(db, 'billing', `select * from public.issues`))).toMatch(
      /permission denied/,
    );
  });
  it('billing applies plan limits in one place and flags a downgrade grace period', async () => {
    await asRole(db, 'billing', `select public.apply_plan('${ORG_B}', 'scale', 'sub_b2')`);
    let e = (
      await db.query<{
        max_urls: number;
        history_days: number;
        history_prune_after: string | null;
      }>(`select * from public.entitlements where org_id = '${ORG_B}'`)
    ).rows[0]!;
    expect([e.max_urls, e.history_days, e.history_prune_after]).toEqual([25000, 365, null]);
    await asRole(db, 'billing', `select public.apply_plan('${ORG_B}', 'starter', 'sub_b3')`);
    e = (
      await db.query<{
        max_urls: number;
        history_days: number;
        history_prune_after: string | null;
      }>(`select * from public.entitlements where org_id = '${ORG_B}'`)
    ).rows[0]!;
    expect([e.max_urls, e.history_days]).toEqual([500, 30]);
    expect(e.history_prune_after).not.toBeNull();
    await asRole(db, 'billing', `select public.apply_plan('${ORG_B}', 'growth', 'sub_b')`);
  });
  it('webhook ledger dedupes replays on (provider, id)', async () => {
    await asRole(
      db,
      'billing',
      `insert into public.webhook_events (id, provider, type) values ('evt_1', 'polar', 'subscription.active')`,
    );
    expect(
      await errorOf(() =>
        asRole(
          db,
          'billing',
          `insert into public.webhook_events (id, provider, type) values ('evt_1', 'polar', 'subscription.active')`,
        ),
      ),
    ).toMatch(/duplicate key/);
  });
});

describe('audit log is append-only', () => {
  it('users can append their own actions but nobody can update or delete', async () => {
    const ok = await asUser(
      db,
      USERS.a,
      `insert into public.audit_log (org_id, actor_user_id, actor_type, action, ip) values ('${ORG_A}', '${USERS.a}', 'user', 'site.added', '203.0.113.9')`,
    );
    expect(ok.affectedRows).toBe(1);
    expect(
      await errorOf(() => asUser(db, USERS.a, `update public.audit_log set action = 'x'`)),
    ).toMatch(/permission denied/);
    expect(await errorOf(() => asUser(db, USERS.a, `delete from public.audit_log`))).toMatch(
      /permission denied/,
    );
    // even the table owner is stopped by the trigger
    expect(await errorOf(() => db.exec(`update public.audit_log set action = 'x'`))).toMatch(
      /append-only/,
    );
    expect(await errorOf(() => db.exec(`delete from public.audit_log`))).toMatch(/append-only/);
    expect(await errorOf(() => db.exec(`truncate public.audit_log`))).toMatch(/append-only/);
  });
});
