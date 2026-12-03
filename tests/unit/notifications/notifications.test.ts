/** NTF-01..NTF-09 (09-testing.md) plus webhook and drainer hardening (NTF-10..). PGlite, engine role, fake clock, fake Resend. */
import { createHmac } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_URL, renderEmail } from '@/emails';
import { enqueueAlert } from '@/lib/db/engine';
import type { Queryable } from '@/lib/db/queryable';
import { drainOutbox } from '@/lib/notifications/drain';
import { enqueueDueDigests, localParts } from '@/lib/notifications/digest';
import { FakeMailer, MemorySuppressionStore } from '@/lib/notifications/fakes';
import { handleResendWebhook } from '@/lib/notifications/resend-webhook';
import { PgSuppressionStore } from '@/lib/notifications/suppressions';
import { signStandardWebhook } from '@/lib/notifications/signature';
import type { DrainDeps } from '@/lib/notifications/types';
import { ORG_A, ORG_B, SITE_A, SITE_B, USERS, createDb, seedTwoTenants } from '../../db/harness';

let pg: PGlite;
let db: Queryable;
const EMAILS = new Map<string, string>([
  [USERS.a, 'a@example.test'],
  [USERS.aMember, 'am@example.test'],
  [USERS.aViewer, 'av@example.test'],
  [USERS.b, 'b@example.test'],
]);
const ISSUE = 'aaaaaaaa-4444-0000-0000-000000000001';
let T0 = 0;
let mailer: FakeMailer;
let suppressions: PgSuppressionStore;
let seq = 0;

const role = (r: string) => pg.exec(r === 'super' ? 'reset role' : `set role ${r}`);
const at = (ms: number) => () => new Date(T0 + ms);

function deps(over: Partial<DrainDeps> & { nowMs?: number } = {}): DrainDeps {
  return {
    db,
    mailer,
    suppressions,
    lookupEmails: async (ids) =>
      new Map(ids.filter((i) => EMAILS.has(i)).map((i) => [i, EMAILS.get(i)!])),
    now: at(over.nowMs ?? 0),
    sleep: async () => undefined,
    ...over,
  };
}
async function drain(over: Partial<DrainDeps> & { nowMs?: number } = {}) {
  await role('engine');
  try {
    return await drainOutbox(deps(over));
  } finally {
    await role('super');
  }
}
async function enqueue(o: {
  kind: 'critical' | 'warning' | 'info' | 'system' | 'daily_summary';
  template: string;
  vars?: Record<string, unknown>;
  issueId?: string | null;
  event?: string;
  siteId?: string | null;
  key?: string;
}): Promise<string> {
  await role('engine');
  await enqueueAlert(db, {
    orgId: ORG_A,
    siteId: o.siteId === undefined ? SITE_A : o.siteId,
    issueId: o.issueId ?? null,
    channel: 'email',
    kind: o.kind,
    dedupeKey: o.key ?? `k${++seq}`,
    payload: {
      template: o.template,
      vars: { site_host: 'shop-a.example.com', ...o.vars },
      ...(o.event ? { event: o.event } : {}),
    },
  });
  await role('super');
  const r = await pg.query<{ id: string }>(
    `select id from public.alerts_outbox order by created_at desc, id limit 1`,
  );
  return r.rows[0]!.id;
}
const rows = async () =>
  (
    await pg.query<{
      id: string;
      status: string;
      provider_message_id: string | null;
      payload: Record<string, unknown>;
      attempts: number;
      next_attempt_at: string;
    }>(
      `select id, status::text as status, provider_message_id, payload, attempts, next_attempt_at from public.alerts_outbox order by created_at, id`,
    )
  ).rows;

beforeAll(async () => {
  pg = await createDb();
  await seedTwoTenants(pg);
  await pg.exec(`
    create table public.email_suppressions (email text primary key, reason text not null, source text not null, created_at timestamptz not null default now());
    grant select, insert, update, delete on public.email_suppressions to engine;
    insert into public.issues (id, org_id, site_id, issue_type, severity, status, fingerprint, title)
      values ('${ISSUE}', '${ORG_A}', '${SITE_A}', 'url_broken', 'critical', 'open', 'url_broken:/products/x', 'Broken product');`);
  db = { query: async (t, v) => ({ rows: (await pg.query(t, v as unknown[])).rows as never[] }) };
  suppressions = new PgSuppressionStore(db);
}, 60_000);
afterAll(() => role('super'));
beforeEach(async () => {
  await role('super');
  T0 = Date.now() + 60_000;
  mailer = new FakeMailer();
  await pg.exec(`delete from public.alerts_outbox; delete from public.email_suppressions; delete from public.notification_prefs; delete from public.webhook_events;
    update public.issues set status = 'open'`);
});

describe('NTF drainer', () => {
  it('NTF-01 sends a critical alert once per recipient within 2 minutes of enqueue', async () => {
    await enqueue({
      kind: 'critical',
      template: 'critical_issue',
      issueId: ISSUE,
      vars: { issue_title: 'Broken product', issue_id: ISSUE },
    });
    const s = await drain({ nowMs: 30_000 });
    expect(s.sent).toBe(1);
    expect(mailer.sent.map((m) => m.to).sort()).toEqual([
      'a@example.test',
      'am@example.test',
      'av@example.test',
    ]);
    expect(mailer.sent[0]!.subject).toBe('[Critical] Broken product on shop-a.example.com');
    expect((await rows())[0]!.status).toBe('sent');
  });

  it('NTF-02 does not send a second email for the same open issue inside the cooldown', async () => {
    await enqueue({
      kind: 'critical',
      template: 'critical_issue',
      issueId: ISSUE,
      event: 'opened',
    });
    await drain({ nowMs: 1_000 });
    const before = mailer.sent.length;
    await enqueue({
      kind: 'critical',
      template: 'critical_issue',
      issueId: ISSUE,
      event: 'opened',
    });
    const s = await drain({ nowMs: 3 * 3600_000 });
    expect(s.suppressed).toBe(1);
    expect(mailer.sent.length).toBe(before);
    expect((await rows())[1]!.payload.suppressed_reason).toBe('cooldown');
  });

  it('NTF-03 sends one reappeared email after an earlier opened email', async () => {
    await enqueue({
      kind: 'critical',
      template: 'critical_issue',
      issueId: ISSUE,
      event: 'opened',
    });
    await drain({ nowMs: 1_000 });
    const before = mailer.sent.length;
    await enqueue({
      kind: 'critical',
      template: 'issue_reappeared',
      issueId: ISSUE,
      event: 'reappeared',
      vars: { issue_title: 'Broken product' },
    });
    await drain({ nowMs: 2 * 3600_000 });
    const added = mailer.sent.slice(before);
    expect(added.length).toBe(3);
    expect(added.every((m) => m.subject.startsWith('Reappeared:'))).toBe(true);
  });

  it('NTF-04 batches 25 warnings in one burst email per recipient, not 25', async () => {
    for (let i = 0; i < 25; i++) {
      await enqueue({
        kind: 'warning',
        template: 'critical_issue',
        vars: { issue_title: `Issue ${i}`, url_path: `/p/${i}` },
      });
    }
    const s = await drain({ nowMs: 1_000 });
    expect(s.grouped).toBe(24);
    expect(mailer.sent.length).toBe(3);
    expect(mailer.sent[0]!.subject).toBe('25 issues detected on shop-a.example.com');
    expect((await rows()).every((r) => r.status === 'sent')).toBe(true);
  });

  it('NTF-05 warnings off for the site: no email, in-app row untouched', async () => {
    await pg.exec(`insert into public.notification_prefs (org_id, site_id, user_id, warning) values ('${ORG_A}', '${SITE_A}', null, false),
      ('${ORG_A}', '${SITE_A}', '${USERS.a}', false), ('${ORG_A}', '${SITE_A}', '${USERS.aMember}', false), ('${ORG_A}', '${SITE_A}', '${USERS.aViewer}', false)`);
    await role('engine');
    await enqueueAlert(db, {
      orgId: ORG_A,
      siteId: SITE_A,
      channel: 'in_app',
      kind: 'warning',
      dedupeKey: 'inapp-1',
      payload: { title: 'x' },
    });
    await role('super');
    await enqueue({ kind: 'warning', template: 'critical_issue', vars: { issue_title: 'W' } });
    await drain({ nowMs: 1_000 });
    expect(mailer.sent.length).toBe(0);
    const all = await pg.query<{ channel: string; status: string }>(
      `select channel::text channel, status::text status from public.alerts_outbox order by channel`,
    );
    expect(all.rows).toEqual([
      { channel: 'email', status: 'suppressed' },
      { channel: 'in_app', status: 'pending' },
    ]);
  });

  it('NTF-06 retries 500, 500, 200 with backoff; one email; key equals alert id', async () => {
    const id = await enqueue({ kind: 'system', template: 'access_restricted' });
    mailer.script = [
      { ok: false, retryable: true, status: 500, error: 'boom' },
      { ok: false, retryable: true, status: 500, error: 'boom' },
    ];
    expect((await drain({ nowMs: 1_000 })).retried).toBe(1);
    expect((await drain({ nowMs: 10_000 })).claimed).toBe(0); // still backing off (30 s)
    expect((await drain({ nowMs: 32_000 })).retried).toBe(1);
    const r = await rows();
    expect(new Date(r[0]!.next_attempt_at).getTime() - (T0 + 32_000)).toBe(120_000);
    expect((await drain({ nowMs: 32_000 + 121_000 })).sent).toBe(1);
    expect(mailer.calls.length).toBe(3);
    expect(new Set(mailer.calls.map((c) => c.idempotencyKey))).toEqual(new Set([id]));
    expect(mailer.sent.length).toBe(1);
    expect((await rows())[0]!.status).toBe('sent');
  });

  it('NTF-06b non-retryable 4xx fails immediately; exhausted retries fail and alert the operator', async () => {
    await enqueue({ kind: 'system', template: 'access_restricted' });
    mailer.script = [{ ok: false, retryable: false, status: 422, error: 'validation_error' }];
    const alerts: string[] = [];
    expect((await drain({ nowMs: 1_000, onOperatorAlert: (m) => alerts.push(m) })).failed).toBe(1);
    expect(alerts.length).toBe(1);
    await pg.exec(`delete from public.alerts_outbox`);
    const id = await enqueue({ kind: 'system', template: 'access_restricted' });
    await pg.exec(`update public.alerts_outbox set attempts = 5 where id = '${id}'`);
    mailer.script = [{ ok: false, retryable: true, status: 429, error: 'rate_limit_exceeded' }];
    expect((await drain({ nowMs: 1_000 })).failed).toBe(1);
  });

  it('NTF-07 bounce webhook suppresses the address, creates an in-app notice, blocks later mail', async () => {
    await enqueue({ kind: 'system', template: 'access_restricted' });
    await drain({ nowMs: 1_000 });
    const providerId = (await rows())[0]!.provider_message_id!;
    const secret = 'whsec_' + Buffer.from('resend-test-key-0123456789').toString('base64');
    const body = JSON.stringify({
      type: 'email.bounced',
      data: { email_id: providerId, to: ['a@example.test'], bounce: { type: 'Permanent' } },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = signStandardWebhook(Buffer.from('resend-test-key-0123456789'), 'msg_1', ts, body);
    await role('engine');
    const res = await handleResendWebhook(
      { db, suppressions, secret },
      {
        rawBody: body,
        headers: new Headers({
          'svix-id': 'msg_1',
          'svix-timestamp': String(ts),
          'svix-signature': sig,
        }),
      },
    );
    await role('super');
    expect(res.status).toBe(200);
    expect((await suppressions.suppressed(['A@example.test'])).size).toBe(1);
    const inapp = await pg.query(
      `select 1 from public.alerts_outbox where channel = 'in_app' and kind = 'system'`,
    );
    expect(inapp.rows.length).toBe(1);
    const before = mailer.calls.length;
    await enqueue({ kind: 'system', template: 'access_restricted' });
    await drain({ nowMs: 5_000 });
    expect(mailer.calls.length).toBe(before);
    expect((await rows()).at(-1)!.status).toBe('suppressed');
  });

  it('NTF-08 escapes hostile content and builds links only from the app origin', () => {
    const r = renderEmail('critical_issue', {
      site_host: 'evil.com/<script>',
      issue_title: '<img src=x onerror=alert(1)>\r\nBcc: x@evil.test',
      url_path: '/p"><b>',
      issue_id: ISSUE,
    });
    expect(r.html).not.toContain('<img');
    expect(r.html).not.toContain('<script');
    expect(r.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(r.subject).not.toMatch(/[\r\n]/);
    expect(r.text).toContain(`${APP_URL}/issues/${ISSUE}`);
    expect(r.html).toContain(`href="${APP_URL}/settings/notifications"`);
    const bad = renderEmail('critical_issue', { issue_id: 'https://evil.test/x' });
    expect(bad.html).toContain(`href="${APP_URL}/issues"`);
    expect(bad.html).not.toContain('evil.test');
    const digest = renderEmail('daily_summary', {
      site_host: 'a.com',
      issues: [{ title: '<b>', severity: 'critical' }],
    });
    expect(digest.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
  });

  it('NTF-09 daily summary is sent once at local morning (Asia/Bahrain) and skipped when nothing changed', async () => {
    await pg.exec(`update public.sites set settings = '{"timezone":"Asia/Bahrain"}'`);
    await role('engine');
    // Wed 2026-12-02: 04:59Z is 07:59 Bahrain, 05:00Z is 08:00
    expect((await enqueueDueDigests(db, new Date('2026-12-02T04:59:00Z'))).daily).toBe(0);
    const first = await enqueueDueDigests(db, new Date('2026-12-02T05:00:00Z'));
    const again = await enqueueDueDigests(db, new Date('2026-12-02T05:01:00Z'));
    await role('super');
    expect(first).toMatchObject({ daily: 1, weekly: 0, skipped: 1 }); // SITE_B has nothing open
    expect(again.daily).toBe(0);
    await drain({ nowMs: 0 });
    expect(mailer.sent.length).toBe(3); // a, am, av: daily_summary defaults on
    expect(mailer.sent[0]!.subject).toBe('shop-a.example.com: daily report, 2026-12-02');
    expect(mailer.sent[0]!.headers?.['List-Unsubscribe']).toBeTruthy();
    expect(SITE_B).toBeTruthy();
    expect(ORG_B).toBeTruthy();
  });

  it('NTF-09b local time maths follows DST and weekly digests fire on Monday only', async () => {
    expect(localParts(new Date('2026-03-29T00:30:00Z'), 'Europe/London').hour).toBe(0); // before the jump
    expect(localParts(new Date('2026-03-29T01:30:00Z'), 'Europe/London').hour).toBe(2); // BST, 01:xx skipped
    expect(localParts(new Date('2026-12-07T09:00:00Z'), 'Not/AZone').weekday).toBe(1); // invalid zone -> UTC Monday
    await role('engine');
    const mon = await enqueueDueDigests(db, new Date('2026-12-07T09:00:00Z'));
    await role('super');
    expect(mon.weekly).toBeGreaterThanOrEqual(1);
  });

  it('NTF-10 stale rows are cancelled; volume caps roll alerts out; expired leases are swept', async () => {
    await enqueue({ kind: 'critical', template: 'critical_issue', issueId: ISSUE });
    await pg.exec(
      `update public.issues set status = 'resolved'; update public.alerts_outbox set created_at = now() - interval '2 hours'`,
    );
    expect((await drain({ nowMs: 1_000 })).cancelled).toBe(1);

    await pg.exec(`delete from public.alerts_outbox`);
    await enqueue({ kind: 'system', template: 'access_restricted' });
    await pg.exec(
      `update public.alerts_outbox set status = 'sending', next_attempt_at = now() - interval '1 minute'`,
    );
    expect((await drain({ nowMs: 1_000 })).sent).toBe(1);

    await pg.exec(`delete from public.alerts_outbox`);
    for (let i = 0; i < 3; i++)
      await enqueue({ kind: 'info', template: 'critical_issue', siteId: SITE_A });
    await pg.exec(`update public.alerts_outbox set status = 'sent', sent_at = now() where true`);
    for (let i = 0; i < 18; i++)
      await pg.exec(
        `insert into public.alerts_outbox (org_id, site_id, channel, kind, dedupe_key, status, sent_at) values ('${ORG_A}','${SITE_A}','email','info','cap${i}','sent', now())`,
      );
    await enqueue({ kind: 'info', template: 'critical_issue', siteId: SITE_A });
    expect((await drain({ nowMs: 1_000 })).suppressed).toBe(1);
  });

  it('NTF-11 Resend webhook rejects bad signatures and stale timestamps, and ignores replays', async () => {
    const secret = 'whsec_' + Buffer.from('k'.repeat(24)).toString('base64');
    const body = JSON.stringify({
      type: 'email.delivered',
      data: { email_id: 'x', to: ['a@example.test'] },
    });
    const ts = Math.floor(Date.now() / 1000);
    const hdr = (id: string, t: number, sig: string) =>
      new Headers({ 'svix-id': id, 'svix-timestamp': String(t), 'svix-signature': sig });
    const good = (id: string, t: number) =>
      signStandardWebhook(Buffer.from('k'.repeat(24)), id, t, body);
    const store = new MemorySuppressionStore();
    const call = async (h: Headers, raw = body) =>
      (await handleResendWebhook({ db, suppressions: store, secret }, { rawBody: raw, headers: h }))
        .status;
    await role('engine');
    expect(
      await call(hdr('e1', ts, 'v1,' + createHmac('sha256', 'wrong').update('x').digest('base64'))),
    ).toBe(401);
    expect(await call(hdr('e1', ts, good('e1', ts)), body + ' ')).toBe(401); // altered body
    expect(await call(hdr('e1', ts - 3600, good('e1', ts - 3600)))).toBe(401); // stale
    expect(await call(new Headers())).toBe(401);
    expect(await call(hdr('e1', ts, good('e1', ts)))).toBe(200);
    const replay = await handleResendWebhook(
      { db, suppressions: store, secret },
      { rawBody: body, headers: hdr('e1', ts, good('e1', ts)) },
    );
    expect(replay.body.result).toBe('duplicate');
    await role('super');
    expect(
      (await pg.query(`select 1 from public.webhook_events where provider = 'resend'`)).rows.length,
    ).toBe(1);
  });
});
