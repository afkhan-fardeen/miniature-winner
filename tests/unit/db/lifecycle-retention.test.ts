/** ISS-03/11/12 (issue lifecycle at the DB layer), partitions, and the retention sweep (03-data.md "Pruning strategy"). */
import type { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ORG_A,
  ORG_B,
  SITE_A,
  SITE_B,
  USERS,
  asUser,
  createDb,
  errorOf,
  seedTwoTenants,
} from '../../db/harness';

let db: PGlite;
const q = async <T extends Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;
const STATUSES = ['new', 'open', 'acknowledged', 'resolved', 'ignored'] as const;
const ALLOWED = new Set([
  'new>open',
  'open>acknowledged',
  'open>resolved',
  'open>ignored',
  'acknowledged>resolved',
  'acknowledged>ignored',
  'resolved>open',
  'ignored>open',
]);

async function newIssue(
  status: string,
  fp = 'url_broken:/p',
  org = ORG_A,
  site = SITE_A,
): Promise<string> {
  const r = await q<{
    id: string;
  }>(`insert into public.issues (org_id, site_id, issue_type, severity, status, fingerprint, title)
    values ('${org}', '${site}', 'url_broken', 'critical', '${status}', '${fp}', 't') returning id`);
  return r[0]!.id;
}

beforeEach(async () => {
  db = await createDb();
  await seedTwoTenants(db);
}, 60_000);

describe('ISS-03 allowed transitions (engine and user)', () => {
  it('accepts exactly the documented pairs for the engine role', async () => {
    for (const from of STATUSES)
      for (const to of STATUSES) {
        if (from === to) continue;
        const id = await newIssue(from, `fp:${from}:${to}`);
        const err = await errorOf(async () => {
          await db.exec('set role engine');
          try {
            await db.exec(`update public.issues set status = '${to}' where id = '${id}'`);
          } finally {
            await db.exec('reset role');
          }
        });
        expect(err === null, `${from}>${to}`).toBe(ALLOWED.has(`${from}>${to}`));
      }
  });

  it('resolved -> open is engine only; users cannot reopen', async () => {
    const id = await newIssue('resolved');
    expect(
      await errorOf(() =>
        asUser(db, USERS.a, `update public.issues set status = 'open' where id = '${id}'`),
      ),
    ).toMatch(/not allowed/);
  });

  it('stamps resolved_at, reopened_count and clears them on reopen; logs events', async () => {
    const id = await newIssue('open');
    await asUser(db, USERS.a, `update public.issues set status = 'resolved' where id = '${id}'`);
    let row = (
      await q<{ resolved_at: string | null; reopened_count: number }>(
        `select resolved_at, reopened_count from public.issues where id = '${id}'`,
      )
    )[0]!;
    expect(row.resolved_at).not.toBeNull();
    await db.exec(`update public.issues set status = 'open' where id = '${id}'`);
    row = (
      await q<{ resolved_at: string | null; reopened_count: number }>(
        `select resolved_at, reopened_count from public.issues where id = '${id}'`,
      )
    )[0]!;
    expect([row.resolved_at, row.reopened_count]).toEqual([null, 1]);
    const ev = await q<{ event: string }>(
      `select event from public.issue_events where issue_id = '${id}' order by id`,
    );
    expect(ev.map((e) => e.event)).toEqual(['resolved', 'reopened']);
  });

  it('ISS-01 / ISS-11 one active issue per (site, fingerprint); a resolved one does not block a new one', async () => {
    const id = await newIssue('open', 'dup');
    expect(await errorOf(() => newIssue('new', 'dup'))).toMatch(/duplicate key/);
    expect(await errorOf(() => newIssue('ignored', 'dup'))).toMatch(/duplicate key/);
    await db.exec(`update public.issues set status = 'resolved' where id = '${id}'`);
    await expect(newIssue('new', 'dup')).resolves.toBeTruthy();
    // same fingerprint on another site is independent
    await expect(newIssue('new', 'dup', ORG_B, SITE_B)).resolves.toBeTruthy();
  });
});

describe('partitions', () => {
  it('ensure_partitions creates current + 2 months with RLS on, is idempotent, and routes rows', async () => {
    const names = async () =>
      (
        await q<{ relname: string }>(
          `select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent where p.relname = 'check_results' order by 1`,
        )
      ).map((r) => r.relname);
    expect(await names()).toHaveLength(3);
    expect((await q<{ n: number }>(`select app.ensure_partitions(2) as n`))[0]!.n).toBe(0);
    expect((await q<{ n: number }>(`select app.ensure_partitions(4) as n`))[0]!.n).toBe(2);
    const off = await q<{ relname: string }>(
      `select relname from pg_class where relname like 'check_results_y%' and relkind = 'r' and not relrowsecurity`,
    );
    expect(off).toEqual([]);
    await db.exec(
      `insert into public.check_results (org_id, site_id, check_id, outcome) values ('${ORG_A}', '${SITE_A}', gen_random_uuid(), 'fail')`,
    );
    expect(
      (await q<{ n: number }>(`select count(*)::int as n from public.check_results`))[0]!.n,
    ).toBe(1);
  });

  it('drop_old_partitions detaches and drops months older than 13 and keeps recent ones', async () => {
    await db.exec(`
      create table public.check_results_y2020m01 partition of public.check_results for values from ('2020-01-01') to ('2020-02-01');
      create table public.check_results_y2020m02 partition of public.check_results for values from ('2020-02-01') to ('2020-03-01');`);
    expect((await q<{ n: number }>(`select app.drop_old_partitions(13) as n`))[0]!.n).toBe(2);
    expect(
      (
        await q<{ n: number }>(
          `select count(*)::int as n from pg_class where relname like 'check_results_y2020%'`,
        )
      )[0]!.n,
    ).toBe(0);
    expect(
      (
        await q<{ n: number }>(
          `select count(*)::int as n from pg_class where relname like 'check_results_y%' and relkind = 'r'`,
        )
      )[0]!.n,
    ).toBe(3);
  });

  it('REL-01 a retried worker cannot insert a second result for the same (job, attempt), even with a new timestamp', async () => {
    const args = `('${ORG_A}', '${SITE_A}', gen_random_uuid(), null, 7, 1, 'fail', 503, 120, null, null, null, null)`;
    const call = (a: string) => `select public.insert_check_result(${a.slice(1, -1)}) as id`;
    const first = (await q<{ id: number | null }>(call(args)))[0]!.id;
    expect(first).not.toBeNull();
    // same job + attempt, different check id and later clock: still deduped by check_result_keys
    expect((await q<{ id: number | null }>(call(args)))[0]!.id).toBeNull();
    const next = `('${ORG_A}', '${SITE_A}', gen_random_uuid(), null, 7, 2, 'fail', 503, 120, null, null, null, null)`;
    expect((await q<{ id: number | null }>(call(next)))[0]!.id).not.toBeNull();
    expect(
      (await q<{ n: number }>(`select count(*)::int as n from public.check_results`))[0]!.n,
    ).toBe(2);
  });
});

describe('retention sweep (03-data.md; named REL-09 there, but REL-09 in 09-testing.md is backpressure)', () => {
  async function seedHistory(org: string, site: string, tag: string) {
    const res = (
      await q<{ id: string }>(
        `insert into public.resources (site_id, org_id, kind, url_path) values ('${site}', '${org}', 'product', '/r-${tag}') returning id`,
      )
    )[0]!.id;
    return res;
  }

  it('ISS-12 purges resolved issues past plan history, never open ones, and is idempotent', async () => {
    // Org A starter (30 d), Org B growth (90 d)
    const mk = async (org: string, site: string, fp: string, status: string, days: number) => {
      const id = await newIssue(status, fp, org, site);
      if (status === 'resolved')
        await db.exec(
          `update public.issues set resolved_at = now() - interval '${days} days' where id = '${id}'`,
        );
      return id;
    };
    const aOld = await mk(ORG_A, SITE_A, 'a-old', 'resolved', 40);
    const aNew = await mk(ORG_A, SITE_A, 'a-new', 'resolved', 10);
    const aOpen = await mk(ORG_A, SITE_A, 'a-open', 'open', 0);
    await db.exec(
      `update public.issues set first_detected_at = now() - interval '400 days' where id = '${aOpen}'`,
    );
    const bMid = await mk(ORG_B, SITE_B, 'b-mid', 'resolved', 40);
    const bOld = await mk(ORG_B, SITE_B, 'b-old', 'resolved', 100);
    await db.exec(
      `insert into public.issue_events (issue_id, org_id, event) values ('${aOld}', '${ORG_A}', 'detected')`,
    );
    await db.exec(`call app.retention_sweep()`);
    const left = (await q<{ id: string }>(`select id from public.issues`)).map((r) => r.id).sort();
    expect(left).toEqual([aNew, aOpen, bMid].sort());
    expect(
      (
        await q<{ n: number }>(
          `select count(*)::int as n from public.issue_events where issue_id = '${aOld}'`,
        )
      )[0]!.n,
    ).toBe(0);
    await db.exec(`call app.retention_sweep()`);
    expect((await q<{ n: number }>(`select count(*)::int as n from public.issues`))[0]!.n).toBe(3);
    expect(bOld).toBeTruthy();
  });

  it('keeps the newest snapshot per resource even when it is older than the window', async () => {
    const res = await seedHistory(ORG_A, SITE_A, 's');
    for (const d of [90, 60, 45]) {
      await db.exec(
        `insert into public.seo_snapshots (resource_id, site_id, org_id, title, content_hash, captured_at) values ('${res}', '${SITE_A}', '${ORG_A}', 't${d}', 'h${d}', now() - interval '${d} days')`,
      );
    }
    await db.exec(
      `insert into public.sitemap_snapshots (site_id, org_id, sitemap_url, url_count, content_hash, fetched_at) values ('${SITE_A}', '${ORG_A}', 'u', 1, 'h', now() - interval '200 days')`,
    );
    await db.exec(`call app.retention_sweep()`);
    const left = await q<{ title: string }>(`select title from public.seo_snapshots`);
    expect(left.map((l) => l.title)).toEqual(['t45']);
    expect(
      (await q<{ n: number }>(`select count(*)::int as n from public.sitemap_snapshots`))[0]!.n,
    ).toBe(1);
  });

  it('honours the 7-day downgrade grace before pruning', async () => {
    const id = await newIssue('open', 'grace');
    await db.exec(`update public.issues set status = 'resolved' where id = '${id}'`);
    await db.exec(
      `update public.issues set resolved_at = now() - interval '60 days' where id = '${id}'`,
    );
    await db.exec(
      `update public.entitlements set history_prune_after = now() + interval '3 days' where org_id = '${ORG_A}'`,
    );
    await db.exec(`call app.retention_sweep()`);
    expect(
      (
        await q<{ n: number }>(`select count(*)::int as n from public.issues where id = '${id}'`)
      )[0]!.n,
    ).toBe(1);
    await db.exec(
      `update public.entitlements set history_prune_after = now() - interval '1 day' where org_id = '${ORG_A}'`,
    );
    await db.exec(`call app.retention_sweep()`);
    expect(
      (
        await q<{ n: number }>(`select count(*)::int as n from public.issues where id = '${id}'`)
      )[0]!.n,
    ).toBe(0);
  });

  it('prunes jobs, throttle rows, sent alerts, webhook events and old audit rows; stale resources keep open issues', async () => {
    await db.exec(`
      insert into public.jobs (org_id, site_id, kind, host, dedupe_key, status, finished_at) values
        ('${ORG_A}', '${SITE_A}', 'url', 'h', 'done-old', 'done', now() - interval '2 days'),
        ('${ORG_A}', '${SITE_A}', 'url', 'h', 'done-new', 'done', now() - interval '1 hour'),
        ('${ORG_A}', '${SITE_A}', 'url', 'h', 'dead-old', 'dead', now() - interval '40 days'),
        ('${ORG_A}', '${SITE_A}', 'url', 'h', 'queued', 'queued', null);
      insert into public.site_throttle (host, updated_at) values ('old.example.com', now() - interval '8 days'), ('new.example.com', now());
      insert into public.alerts_outbox (org_id, channel, kind, dedupe_key, status, sent_at) values
        ('${ORG_A}', 'email', 'critical', 'sent-old', 'sent', now() - interval '100 days'),
        ('${ORG_A}', 'email', 'critical', 'sent-new', 'sent', now() - interval '1 day'),
        ('${ORG_A}', 'email', 'critical', 'pending-old', 'pending', null);
      insert into public.webhook_events (id, provider, type, received_at) values ('e1', 'polar', 't', now() - interval '100 days'), ('e2', 'polar', 't', now());
      insert into public.audit_log (org_id, actor_type, action, created_at) values ('${ORG_A}', 'system', 'old', now() - interval '400 days'), ('${ORG_A}', 'system', 'new', now());
    `);
    const stale = await seedHistory(ORG_A, SITE_A, 'stale');
    const stale2 = await seedHistory(ORG_A, SITE_A, 'stale2');
    await db.exec(
      `update public.resources set last_seen_at = now() - interval '45 days' where id in ('${stale}', '${stale2}')`,
    );
    await db.exec(
      `insert into public.issues (org_id, site_id, resource_id, issue_type, severity, status, fingerprint, title) values ('${ORG_A}', '${SITE_A}', '${stale}', 'url_broken', 'critical', 'open', 'keep', 't')`,
    );
    await db.exec(`call app.retention_sweep()`);
    const keys = async (t: string, c: string) =>
      (await q<Record<string, string>>(`select ${c} as k from public.${t} order by 1`)).map(
        (r) => r.k,
      );
    expect(await keys('jobs', 'dedupe_key')).toEqual(['done-new', 'queued']);
    expect(await keys('site_throttle', 'host')).toEqual(['new.example.com']);
    expect(await keys('alerts_outbox', 'dedupe_key')).toEqual(['pending-old', 'sent-new']);
    expect(await keys('webhook_events', 'id')).toEqual(['e2']);
    expect(await keys('audit_log', 'action')).toEqual(['new']);
    const res = await q<{ id: string }>(
      `select id from public.resources where url_path like '/r-stale%'`,
    );
    expect(res.map((r) => r.id)).toEqual([stale]);
  });

  it('hard-deletes sites deleted for 30+ days and orgs soft-deleted for 30+ days, cascading history and audit rows', async () => {
    await db.exec(
      `insert into public.sites (id, org_id, domain, status, deleted_at) values ('bbbbbbbb-2222-0000-0000-0000000000dd', '${ORG_B}', 'gone.example.com', 'deleted', now() - interval '31 days')`,
    );
    await db.exec(
      `insert into public.sites (id, org_id, domain, status) values ('bbbbbbbb-2222-0000-0000-0000000000de', '${ORG_B}', 'gone2.example.com', 'verified')`,
    );
    await db.exec(
      `update public.sites set status = 'deleted', deleted_at = now() - interval '5 days' where id = 'bbbbbbbb-2222-0000-0000-0000000000de'`,
    );
    await db.exec(
      `insert into public.audit_log (org_id, actor_type, action) values ('${ORG_A}', 'system', 'x')`,
    );
    await db.exec(
      `update public.orgs set deleted_at = now() - interval '31 days' where id = '${ORG_A}'`,
    );
    await db.exec(`call app.retention_sweep()`);
    expect(
      (await q<{ domain: string }>(`select domain from public.sites order by 1`)).map(
        (s) => s.domain,
      ),
    ).toEqual(['gone2.example.com', 'shop-b.example.com']);
    expect(
      (
        await q<{ n: number }>(`select count(*)::int as n from public.orgs where id = '${ORG_A}'`)
      )[0]!.n,
    ).toBe(0);
    expect(
      (
        await q<{ n: number }>(
          `select count(*)::int as n from public.audit_log where org_id = '${ORG_A}'`,
        )
      )[0]!.n,
    ).toBe(0);
    // soft-deleted org: members lose access immediately (before purge)
  });

  it('a soft-deleted org is invisible to its members straight away', async () => {
    await db.exec(`update public.orgs set deleted_at = now() where id = '${ORG_A}'`);
    expect((await asUser(db, USERS.a, `select * from public.sites`)).rows).toHaveLength(0);
  });

  it('is not callable by engine or authenticated', async () => {
    const { asRole } = await import('../../db/harness');
    expect(await errorOf(() => asRole(db, 'engine', `select app.prune_history()`))).toMatch(
      /permission denied/,
    );
    expect(await errorOf(() => asUser(db, USERS.a, `select app.prune_history()`))).toMatch(
      /permission denied/,
    );
  });
});
