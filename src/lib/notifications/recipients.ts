/** Recipient resolution from org membership and notification_prefs (08-notifications-billing.md, Preferences). */
import type { Queryable } from '@/lib/db/queryable';
import type { AlertKind } from '@/lib/db/types';

interface PrefRow {
  site_id: string | null;
  user_id: string | null;
  critical: boolean;
  warning: boolean;
  info: boolean;
  daily_summary: boolean;
  weekly_summary: boolean;
  extra_recipients: string[];
}

const DEFAULTS = {
  critical: true,
  warning: true,
  info: false,
  daily_summary: true,
  weekly_summary: false,
};

function flag(
  p: Pick<PrefRow, 'critical' | 'warning' | 'info' | 'daily_summary' | 'weekly_summary'>,
  kind: AlertKind,
): boolean {
  switch (kind) {
    case 'critical':
      return p.critical;
    case 'warning':
      return p.warning;
    case 'info':
      return p.info;
    case 'daily_summary':
      return p.daily_summary;
    case 'weekly_summary':
      return p.weekly_summary;
    default:
      return true;
  }
}

/** Member emails plus unexpired pending invitation addresses of the org. */
async function allowedExtraRecipients(
  db: Queryable,
  lookupEmails: (ids: string[]) => Promise<Map<string, string>>,
  orgId: string,
  memberIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  const emails = memberIds.length ? await lookupEmails(memberIds) : new Map<string, string>();
  for (const e of emails.values()) out.add(e.toLowerCase());
  const inv = await db
    .query<{ email: string }>(
      `select email from public.org_invites where org_id = $1::uuid and status = 'pending' and expires_at > now()`,
      [orgId],
    )
    .catch(() => ({ rows: [] as { email: string }[] }));
  for (const r of inv.rows) out.add(r.email.toLowerCase());
  return out;
}

/**
 * Precedence per member: (site,user) > (org,user) > (site,*) > (org,*) > defaults.
 * `system` mail always goes to owners and admins; viewers only get what they opted into.
 */
export async function resolveRecipientEmails(
  db: Queryable,
  lookupEmails: (ids: string[]) => Promise<Map<string, string>>,
  orgId: string,
  siteId: string | null,
  kind: AlertKind,
  extra: string[] = [],
): Promise<string[]> {
  const members = await db.query<{ user_id: string; role: string }>(
    'select user_id, role::text as role from public.org_members where org_id = $1::uuid',
    [orgId],
  );
  const prefs = await db.query<PrefRow>(
    `select site_id, user_id, critical, warning, info, daily_summary, weekly_summary, extra_recipients
       from public.notification_prefs where org_id = $1::uuid and (site_id is null or site_id = $2::uuid)`,
    [orgId, siteId],
  );
  const pick = (userId: string): PrefRow | undefined =>
    prefs.rows.find((p) => p.user_id === userId && siteId !== null && p.site_id === siteId) ??
    prefs.rows.find((p) => p.user_id === userId && p.site_id === null) ??
    prefs.rows.find((p) => p.user_id === null && siteId !== null && p.site_id === siteId) ??
    prefs.rows.find((p) => p.user_id === null && p.site_id === null);

  const ids: string[] = [];
  for (const m of members.rows) {
    if (kind === 'system') {
      if (m.role === 'owner' || m.role === 'admin') ids.push(m.user_id);
      continue;
    }
    if (flag(pick(m.user_id) ?? DEFAULTS, kind)) ids.push(m.user_id);
  }
  const emails = ids.length ? await lookupEmails(ids) : new Map<string, string>();
  const out = new Set<string>();
  for (const id of ids) {
    const e = emails.get(id);
    if (e) out.add(e.toLowerCase());
  }
  if (kind !== 'system') {
    // SEC-38: extra recipients only count while they are still members of the org or hold a pending invitation.
    let allowed: Set<string> | null = null;
    for (const p of prefs.rows) {
      if (p.user_id !== null || !flag(p, kind) || p.extra_recipients.length === 0) continue;
      allowed ??= await allowedExtraRecipients(
        db,
        lookupEmails,
        orgId,
        members.rows.map((m) => m.user_id),
      );
      for (const e of p.extra_recipients)
        if (allowed.has(e.toLowerCase())) out.add(e.toLowerCase());
    }
  }
  for (const e of extra) out.add(e.toLowerCase());
  return [...out];
}
