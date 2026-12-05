/** Invitation email path and extra-recipient filtering (SEC-38). PGlite, engine role, fake Resend. */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFixtureMemberService, mapInviteError, queueInviteEmail } from '@/app/_data/members';
import type { Queryable } from '@/lib/db/queryable';
import { drainOutbox } from '@/lib/notifications/drain';
import { FakeMailer } from '@/lib/notifications/fakes';
import { resolveRecipientEmails } from '@/lib/notifications/recipients';
import { PgSuppressionStore } from '@/lib/notifications/suppressions';
import { ORG_A, USERS, createDb, seedTwoTenants } from '../../db/harness';

let pg: PGlite;
let db: Queryable;
const EMAILS = new Map<string, string>([
  [USERS.a, 'a@example.test'],
  [USERS.aMember, 'am@example.test'],
  [USERS.aViewer, 'av@example.test'],
]);
const lookupEmails = async (ids: string[]) =>
  new Map(ids.filter((i) => EMAILS.has(i)).map((i) => [i, EMAILS.get(i)!]));
const TOKEN = 'ab'.repeat(32);

beforeAll(async () => {
  pg = await createDb();
  await seedTwoTenants(pg);
  db = { query: async (t, v) => ({ rows: (await pg.query(t, v as unknown[])).rows as never[] }) };
}, 60_000);
afterAll(() => pg.close());

describe('invitations by email', () => {
  it('NTF-11 the invitation goes only to the invitee (never owners or admins), with the accept link and a stable dedupe key', async () => {
    await pg.exec('set role engine');
    const first = await queueInviteEmail(db, {
      orgId: ORG_A,
      inviteId: 'inv1',
      email: 'new@example.test',
      orgName: 'Org A',
      inviterName: 'a@example.test',
      token: TOKEN,
      expiresAt: new Date(Date.now() + 864e5).toISOString(),
      sequence: 0,
    });
    const again = await queueInviteEmail(db, {
      orgId: ORG_A,
      inviteId: 'inv1',
      email: 'new@example.test',
      orgName: 'Org A',
      inviterName: 'a@example.test',
      token: TOKEN,
      expiresAt: new Date().toISOString(),
      sequence: 0,
    });
    expect([first, again]).toEqual([true, false]);
    const mailer = new FakeMailer();
    const s = await drainOutbox({
      db,
      mailer,
      suppressions: new PgSuppressionStore(db),
      lookupEmails,
      now: () => new Date(Date.now() + 60_000),
      sleep: async () => undefined,
    });
    await pg.exec('reset role');
    expect(s.sent).toBe(1);
    expect(mailer.sent.map((m) => m.to)).toEqual(['new@example.test']);
    expect(mailer.sent[0]!.html).toContain(`/invite?token=${TOKEN}`);
    expect(mailer.sent[0]!.subject).toContain('Org A');
  });

  it('SEC-38 extra recipients only count while they are members or hold a pending invitation', async () => {
    await pg.exec(`
      alter table public.notification_prefs disable trigger notification_prefs_extra_recipients;
      insert into public.notification_prefs (org_id, extra_recipients) values ('${ORG_A}', '{stale@example.test,am@example.test,pending@example.test}');
      alter table public.notification_prefs enable trigger notification_prefs_extra_recipients;
      insert into public.org_invites (org_id, email, role, token_hash, invited_by)
        values ('${ORG_A}', 'pending@example.test', 'viewer', '${'c'.repeat(64)}', '${USERS.a}');`);
    await pg.exec('set role engine');
    const out = await resolveRecipientEmails(db, lookupEmails, ORG_A, null, 'critical');
    await pg.exec('reset role');
    expect(out).toContain('pending@example.test');
    expect(out).toContain('am@example.test');
    expect(out).not.toContain('stale@example.test');
  });

  it('maps database errors to stable codes and the fixture service validates input', async () => {
    expect(mapInviteError({ message: 'already a member' })).toBe('already_member');
    expect(mapInviteError({ message: 'x', code: '42501' })).toBe('forbidden');
    expect(mapInviteError({ message: 'resend limit' })).toBe('too_soon');
    expect(mapInviteError(null)).toBe('unknown');
    const f = createFixtureMemberService('o@example.test');
    expect(await f.invite('bad', 'member')).toEqual({ ok: false, error: 'invalid_email' });
    expect(await f.invite('o@example.test', 'member')).toEqual({
      ok: false,
      error: 'already_member',
    });
    expect(await f.invite('x@example.test', 'owner' as never)).toEqual({
      ok: false,
      error: 'invalid_role',
    });
    expect(await f.invite('x@example.test', 'viewer')).toEqual({ ok: true });
    const [inv] = await f.listInvites();
    expect(await f.revoke(inv!.id)).toEqual({ ok: true });
    expect(await f.revoke(inv!.id)).toEqual({ ok: false, error: 'not_pending' });
  });
});
