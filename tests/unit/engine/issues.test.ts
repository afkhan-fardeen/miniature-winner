import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IssueStatus } from '@/lib/db/types';
import { fingerprint } from '@/lib/engine/fingerprint';
import { raiseIssue, type IssueScope } from '@/lib/engine/issues';
import { STATUSES, transitionAllowed } from '@/lib/engine/lifecycle';
import type { Finding } from '@/lib/engine/types';
import { runTick } from '@/lib/engine/tick';
import { ORG_A, SITE_A, makeEnv, type Env } from './env';

let env: Env;
let rid: string;
beforeEach(async () => {
  env = await makeEnv();
  rid = (await env.addResource('/products/p', { checks: [] })).resourceId;
}, 60_000);
afterEach(async () => env.pg.close());

const scope = (important = true): IssueScope => ({
  orgId: ORG_A,
  siteId: SITE_A,
  resourceId: rid,
  domain: 'shop-a.example.com',
  path: '/products/p',
  important,
  check: 'url',
  overrides: {},
});
const f404: Finding = { code: 'URL.404', subject: '/products/p', transient: false };
const raise = (f: Finding = f404, important = true) =>
  env.deps.db.transaction((tx) => raiseIssue(tx, scope(important), f, new Date()));

describe('Issue lifecycle', () => {
  it('ISS-01 dedupe on repeat: confirmed 100 times is one issue, counters update, one alert', async () => {
    for (let i = 0; i < 100; i++) await raise();
    const issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]!.detection_count).toBe(100);
    expect((await env.alerts()).filter((a) => a.channel === 'email')).toHaveLength(1);
  });

  it('ISS-02 dedupe key scope: URL 404 and IMG missing on the same product are two issues', async () => {
    await raise();
    await raise({ code: 'IMG.MISSING', subject: '/products/p#/a.jpg', transient: false });
    expect(await env.issues()).toHaveLength(2);
    expect(fingerprint(f404)).not.toBe(
      fingerprint({ code: 'URL.TIMEOUT', subject: '/products/p' }),
    );
  });

  it('ISS-03 allowed transitions: every status pair matches the database state machine', async () => {
    const allowed: [IssueStatus, IssueStatus][] = [];
    for (const a of STATUSES) {
      for (const b of STATUSES) {
        const sql = await env.q<{ ok: boolean }>(
          `select app.issue_transition_allowed($1::issue_status, $2::issue_status, true) as ok`,
          [a, b],
        );
        expect(transitionAllowed(a, b, true), `${a} -> ${b}`).toBe(sql[0]!.ok);
        if (transitionAllowed(a, b, true)) allowed.push([a, b]);
      }
    }
    expect(allowed.map((x) => x.join('>')).sort()).toEqual(
      [
        'new>open',
        'open>acknowledged',
        'open>resolved',
        'open>ignored',
        'acknowledged>resolved',
        'acknowledged>ignored',
        'resolved>open',
        'ignored>open',
      ].sort(),
    );
    expect(transitionAllowed('resolved', 'open', false)).toBe(false); // users cannot reopen
  });

  it('ISS-04 acknowledge: no more reminders, and it still auto-resolves when fixed', async () => {
    await raise();
    await env.pg.exec(`update public.issues set status = 'open'`);
    await env.pg.exec(`update public.issues set status = 'acknowledged'`);
    await env.raw(`update public.issues set first_detected_at = now() - interval '25 hours'`);
    const t = await runTick(env.deps);
    expect(t.escalated).toBe(0);
    // fixed: two passes
    env.store.page('/products/p');
    const c = await env.q<{ id: string }>(
      `insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds, priority) values ('${SITE_A}', '${ORG_A}', '${rid}', 'url', 900, 10) returning id::text as id`,
    );
    void c;
    for (let i = 0; i < 2; i++) {
      await env.due();
      await env.sweep();
      await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    }
    expect((await env.issues())[0]!.status).toBe('resolved');
  });

  it('ISS-05 manual resolve while still broken: next confirmed detection reopens it with one "reappeared" alert', async () => {
    await raise();
    await env.pg.exec(`update public.issues set status = 'open'`);
    await env.pg.exec(`update public.issues set status = 'resolved'`);
    await raise();
    await raise(); // repeat inside the cooldown
    const i = (await env.issues())[0]!;
    expect(i).toMatchObject({ status: 'open', reopened_count: 1 });
    const reopened = (await env.alerts()).filter(
      (a) => a.payload['event'] === 'reopened' && a.channel === 'email',
    );
    expect(reopened).toHaveLength(1);
  });

  it('ISS-06 auto-resolve hysteresis: a pass, then a failing observation resets the streak', async () => {
    await env.pg.exec(
      `insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds, priority) values ('${SITE_A}', '${ORG_A}', '${rid}', 'url', 900, 10)`,
    );
    await env.pg.exec(`update public.resources set is_watchlisted = true`);
    env.store.status('/products/p', 404);
    await env.due();
    await env.sweep();
    await env.drain({ pull: true });
    expect((await env.issues())[0]!.severity).toBe('critical');
    env.store.page('/products/p');
    await env.due();
    await env.sweep();
    expect((await env.issues())[0]!.status).toBe('open');
    env.store.status('/products/p', 404);
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await env.due();
    await env.sweep(); // failing observation (suspect)
    env.store.page('/products/p');
    await env.raw(`update public.issues set updated_at = now() - interval '11 minutes'`);
    await env.drain({ pull: true }); // confirmation sees a pass
    expect((await env.issues())[0]!.status).toBe('open'); // streak was reset: only one pass counted since the failure
  });

  it('ISS-07 reopen window: resolved 5 days ago reopens the same row; 30+ days starts a new one', async () => {
    await raise();
    await env.pg.exec(`update public.issues set status = 'open'`);
    await env.pg.exec(`update public.issues set status = 'resolved'`);
    await env.raw(`update public.issues set resolved_at = now() - interval '5 days'`);
    await raise();
    let issues = await env.issues();
    expect(issues).toHaveLength(1);
    expect(issues[0]!.reopened_count).toBe(1);
    await env.pg.exec(`update public.issues set status = 'resolved'`);
    await env.raw(`update public.issues set resolved_at = now() - interval '31 days'`);
    await raise();
    issues = await env.issues();
    expect(issues).toHaveLength(2);
    expect(issues.filter((i) => i.status === 'new')).toHaveLength(1);
  });

  it('ISS-08 ignore until a date: no alert while ignored; after the date the tick reopens it with one alert', async () => {
    await raise();
    await env.pg.exec(`update public.issues set status = 'open'`);
    await env.pg.exec(
      `update public.issues set status = 'ignored', ignored_until = now() + interval '3 days'`,
    );
    const before = (await env.alerts()).length;
    await raise();
    expect((await env.alerts()).length).toBe(before);
    expect((await env.issues())[0]!.status).toBe('ignored');
    await env.raw(`update public.issues set ignored_until = now() - interval '1 minute'`);
    const t = await runTick(env.deps);
    expect(t.unignored).toBe(1);
    expect((await env.issues())[0]!.status).toBe('open');
    expect((await env.alerts()).length).toBe(before + 2);
  });

  it('ISS-09 ignore survives a resource leaving and re-entering the sitemap', async () => {
    await raise();
    await env.pg.exec(`update public.issues set status = 'open'`);
    await env.pg.exec(`update public.issues set status = 'ignored'`);
    await env.pg.exec(`update public.resources set state = 'missing'`);
    await env.pg.exec(`update public.resources set state = 'active'`);
    const before = (await env.alerts()).length;
    await raise();
    expect((await env.issues())[0]!.status).toBe('ignored');
    expect((await env.alerts()).length).toBe(before);
  });

  it('ISS-10 severity upgrade: Warning issue, product joins the watchlist, Critical with one new alert', async () => {
    await raise(f404, false);
    expect((await env.issues())[0]!.severity).toBe('warning');
    await raise(f404, true);
    await raise(f404, true);
    expect((await env.issues())[0]!.severity).toBe('critical');
    expect(
      (await env.alerts()).filter(
        (a) => a.payload['event'] === 'severity_raised' && a.channel === 'email',
      ),
    ).toHaveLength(1);
  });

  it('ISS-11 concurrent detection: two confirmations at once yield exactly one issue and no error', async () => {
    const res = await Promise.all([raise(), raise()]);
    expect(res.map((r) => r.kind).sort()).toEqual(['created', 'redetected']);
    expect(await env.issues()).toHaveLength(1);
  });

  it('ISS-13 Critical unresolved for 24 h escalates by reminder at most 3 times', async () => {
    await raise();
    await env.raw(`update public.issues set first_detected_at = now() - interval '25 hours'`);
    expect((await runTick(env.deps)).escalated).toBe(1);
    expect((await runTick(env.deps)).escalated).toBe(0); // same day: no second reminder
    await env.raw(`update public.issues set first_detected_at = now() - interval '49 hours'`);
    expect((await runTick(env.deps)).escalated).toBe(1);
    await env.raw(`update public.issues set first_detected_at = now() - interval '200 hours'`);
    expect((await runTick(env.deps)).escalated).toBe(1);
    expect((await runTick(env.deps)).escalated).toBe(0); // ESCALATION_MAX = 3
  });
});
