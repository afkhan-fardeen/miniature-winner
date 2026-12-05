/** Shared engine-to-email payload contract (NTF-01), test-email sender and the site-down decision (URL-08). */
import { brand } from '@/config/brand';
import { describe, expect, it } from 'vitest';
import { renderEmail } from '@/emails';
import { siteDownTripped } from '@/lib/engine/breaker';
import { engineConfig } from '@/lib/engine/config';
import { FakeMailer } from '@/lib/notifications/fakes';
import {
  buildIssueAlertPayload,
  drainEventFor,
  isIssueAlertPayload,
  rawEventsFor,
  selectTemplate,
} from '@/lib/notifications/payload';
import { createTestEmailSender } from '@/lib/notifications/test-email';

const ID = '11111111-1111-4111-8111-111111111111';
const base = {
  issue_id: ID,
  site_id: ID,
  code: 'URL.404',
  severity: 'critical' as const,
  title: 'Page returns 404 or 410: /p',
  domain: 'shop.example.com',
  path: '/p',
};

describe('alert payload contract', () => {
  it('NTF-01 versioned payload round-trips the guard and rejects unknown versions or events', () => {
    const p = buildIssueAlertPayload({ event: 'created', ...base });
    expect(p.v).toBe(1);
    expect(isIssueAlertPayload(p)).toBe(true);
    expect(isIssueAlertPayload({ ...p, v: 2 })).toBe(false);
    expect(isIssueAlertPayload({ ...p, event: 'exploded' })).toBe(false);
    expect(isIssueAlertPayload({ template: 'critical_issue', vars: {} })).toBe(false);
  });

  it('NTF-01 selects the template per alert type', () => {
    const pick = (o: Partial<Parameters<typeof buildIssueAlertPayload>[0]>) =>
      selectTemplate(buildIssueAlertPayload({ event: 'created', ...base, ...o }));
    expect(pick({})).toMatchObject({ template: 'critical_issue' });
    expect(pick({ event: 'reopened' })).toMatchObject({ template: 'issue_reappeared' });
    expect(pick({ severity: 'warning' })).toMatchObject({ template: 'warning_digest_burst' });
    expect(pick({ code: 'SITE.UNREACHABLE' })).toMatchObject({ template: 'scan_failing' });
    expect(pick({ event: 'resolved' })).toEqual({ kind: 'skip', reason: 'resolved_in_app_only' });
  });

  it('NTF-01 rendered subject, link and escaping come from the payload', () => {
    const sel = selectTemplate(
      buildIssueAlertPayload({ event: 'created', ...base, title: 'Bad <b>title</b>' }),
    );
    if (sel.kind !== 'email') throw new Error('expected email');
    const r = renderEmail(sel.template, sel.vars);
    expect(r.subject).toBe('[Critical] Bad <b>title</b> on shop.example.com');
    expect(r.html).not.toContain('<b>title</b>');
    expect(r.html).toContain(`${brand.appUrl}/issues/${ID}`);
  });

  it('NTF-01 engine events map to drainer events and back for cooldown lookups', () => {
    expect(drainEventFor({ event: 'created' })).toBe('opened');
    expect(drainEventFor({ event: 'severity_raised' })).toBe('opened');
    expect(drainEventFor({ event: 'reopened' })).toBe('reappeared');
    expect(drainEventFor({ event: 'escalated' })).toBe('reminder');
    expect(drainEventFor({})).toBe('opened');
    expect(rawEventsFor('opened')).toEqual(expect.arrayContaining(['opened', 'created']));
    expect(rawEventsFor('reappeared')).toContain('reopened');
  });
});

describe('test email sender', () => {
  it('sends once, validates the address and rate limits', async () => {
    const mailer = new FakeMailer();
    let n = 0;
    const s = createTestEmailSender({ mailer, allow: () => ++n <= 1 });
    expect(await s.sendTest('not-an-address')).toEqual({ ok: false, reason: 'invalid_address' });
    expect(await s.sendTest(' Me@Example.test ')).toEqual({ ok: true });
    expect(mailer.sent[0]).toMatchObject({ to: 'me@example.test' });
    expect(await s.sendTest('me@example.test')).toEqual({ ok: false, reason: 'rate_limited' });
    expect(mailer.sent).toHaveLength(1);
  });
});

describe('URL-08 site-down decision', () => {
  const cfg = engineConfig();
  it('needs a minimum count and a majority of URL checks', () => {
    expect(siteDownTripped({ failing: 20, total: 20 }, cfg)).toBe(true);
    expect(siteDownTripped({ failing: 2, total: 2 }, cfg)).toBe(false);
    expect(siteDownTripped({ failing: 3, total: 100 }, cfg)).toBe(false);
    expect(siteDownTripped({ failing: 0, total: 0 }, cfg)).toBe(false);
  });
});
