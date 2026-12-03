/**
 * Daily/weekly digests. No digest_runs table exists, so idempotency comes from the outbox dedupe_key
 * (`digest:daily:<site>:<local date>`), which makes re-enqueueing on every tick a no-op.
 * Site settings (jsonb) supply: timezone (IANA, default UTC), digest_hour (default 8), always_send_digests.
 */
import type { Queryable } from '@/lib/db/queryable';
import { enqueueAlert } from '@/lib/db/engine';

export interface LocalParts {
  date: string; // YYYY-MM-DD in the zone
  hour: number;
  weekday: number; // 1 = Monday ... 7 = Sunday
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** IANA-zone-aware local time (Intl handles DST, so a digest is never skipped or doubled). Invalid zone -> UTC. */
export function localParts(now: Date, timeZone: string): LocalParts {
  const mk = (tz: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    });
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = mk(timeZone);
  } catch {
    fmt = mk('UTC');
  }
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    weekday: WEEKDAYS[p.weekday ?? 'Mon'] ?? 1,
  };
}

/** Due from the target hour until 6 hours later, so a missed tick still catches up but never sends at night. */
export function digestWindowOpen(lp: LocalParts, digestHour: number): boolean {
  return lp.hour >= digestHour && lp.hour < digestHour + 6;
}

interface SiteRow {
  id: string;
  org_id: string;
  domain: string;
  settings: { timezone?: string; digest_hour?: number; always_send_digests?: boolean } | null;
}

export async function enqueueDueDigests(
  db: Queryable,
  now: Date = new Date(),
): Promise<{ daily: number; weekly: number; skipped: number }> {
  const sites = (
    await db.query<SiteRow>(
      `select id, org_id, domain, settings from public.sites where status = 'verified' and deleted_at is null`,
    )
  ).rows;
  const out = { daily: 0, weekly: 0, skipped: 0 };
  for (const s of sites) {
    const st = s.settings ?? {};
    const hour = Number.isInteger(st.digest_hour) ? (st.digest_hour as number) : 8;
    const lp = localParts(now, st.timezone ?? 'UTC');
    if (!digestWindowOpen(lp, hour)) continue;
    const kinds: ('daily' | 'weekly')[] = lp.weekday === 1 ? ['daily', 'weekly'] : ['daily'];
    for (const k of kinds) {
      const days = k === 'daily' ? 1 : 7;
      const since = new Date(now.getTime() - days * 86_400_000).toISOString();
      const stats = (
        await db.query<{
          new_count: number;
          resolved_count: number;
          open_critical: number;
          open_total: number;
        }>(
          `select count(*) filter (where first_detected_at > $2::timestamptz)::int as new_count,
                  count(*) filter (where resolved_at > $2::timestamptz)::int as resolved_count,
                  count(*) filter (where status in ('new','open','acknowledged') and severity = 'critical')::int as open_critical,
                  count(*) filter (where status in ('new','open','acknowledged'))::int as open_total
             from public.issues where site_id = $1::uuid`,
          [s.id, since],
        )
      ).rows[0]!;
      if (
        !st.always_send_digests &&
        stats.new_count === 0 &&
        stats.resolved_count === 0 &&
        stats.open_total === 0
      ) {
        out.skipped++;
        continue;
      }
      const top = (
        await db.query<{
          id: string;
          title: string;
          severity: string;
          evidence: { url_path?: string };
        }>(
          `select id, title, severity::text as severity, evidence from public.issues
            where site_id = $1::uuid and status in ('new','open','acknowledged')
            order by severity desc, last_detected_at desc limit 5`,
          [s.id],
        )
      ).rows;
      const periodKey = k === 'daily' ? lp.date : `${lp.date}`; // weekly fires on Monday, so the date is the week key
      const created = await enqueueAlert(db, {
        orgId: s.org_id,
        siteId: s.id,
        channel: 'email',
        kind: k === 'daily' ? 'daily_summary' : 'weekly_summary',
        dedupeKey: `digest:${k}:${s.id}:${periodKey}`,
        payload: {
          template: k === 'daily' ? 'daily_summary' : 'weekly_summary',
          vars: {
            site_host: s.domain,
            site_id: s.id,
            date: lp.date,
            new_count: stats.new_count,
            resolved_count: stats.resolved_count,
            open_critical: stats.open_critical,
            issues: top.map((t) => ({
              title: t.title,
              severity: t.severity,
              url_path: t.evidence?.url_path ?? '/',
            })),
          },
        },
      });
      if (created) out[k]++;
    }
  }
  return out;
}
