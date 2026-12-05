/**
 * Outbox drainer: claim -> cancel stale -> cooldown -> group -> caps -> recipients -> suppression -> send -> settle.
 * Works on the existing public.alerts_outbox (email channel only; in-app rows are read by the UI directly).
 *
 * Payload contracts for email rows:
 *   - Engine issue alerts: versioned `IssueAlertPayloadV1` (see ./payload.ts); template and subject are chosen here.
 *   - Everything else (billing, digests, system): { template: TemplateName, vars: {...}, event?, to?: string[] }
 *   - Any row may carry `rendered: { subject, html, text, headers, sender }`, which wins over re-rendering.
 * `rendered` (when present) wins over re-rendering, so template edits cannot alter a queued alert.
 * Lease: the `sending` row's next_attempt_at is pushed to now + lease; the sweeper returns expired leases to pending.
 */
import { renderEmail, type RenderedEmail, type TemplateName, type TemplateVars } from '@/emails';
import type { AlertKind, Json } from '@/lib/db/types';
import {
  drainEventFor,
  isIssueAlertPayload,
  rawEventsFor,
  selectTemplate,
  type IssueFacts,
} from './payload';
import { resolveRecipientEmails } from './recipients';
import {
  DEFAULT_DRAIN_CONFIG,
  type DrainConfig,
  type DrainDeps,
  type DrainSummary,
  type EmailMessage,
} from './types';

interface Row {
  id: string;
  org_id: string;
  site_id: string | null;
  issue_id: string | null;
  kind: AlertKind;
  dedupe_key: string;
  payload: Record<string, Json | undefined>;
  attempts: number;
  created_at: string;
}

const KIND_RANK: Record<string, number> = { info: 0, warning: 1, critical: 2 };

export function backoffFor(attempts: number, cfg: Pick<DrainConfig, 'backoffMs'>): number {
  return cfg.backoffMs[Math.min(Math.max(attempts, 1), cfg.backoffMs.length) - 1] ?? 21_600_000;
}

type Content = { rendered: RenderedEmail } | { skip: string } | null;

async function issueFacts(db: DrainDeps['db'], row: Row): Promise<IssueFacts> {
  if (!row.issue_id) return {};
  const r = await db.query<{
    created_at: string;
    evidence: Record<string, Json | undefined> | null;
  }>(
    `select coalesce(first_detected_at, created_at)::text as created_at, evidence from public.issues where id = $1::uuid`,
    [row.issue_id],
  );
  const i = r.rows[0];
  if (!i) return {};
  const ev = i.evidence ?? {};
  const detail = (typeof ev.detail === 'object' && ev.detail !== null ? ev.detail : {}) as Record<
    string,
    Json
  >;
  const status = detail.status ?? detail.http_status;
  return {
    first_detected: new Date(i.created_at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
    ...(typeof status === 'number' || typeof status === 'string' ? { status_code: status } : {}),
    ...(typeof detail.failing_urls === 'number' ? { failing_urls: detail.failing_urls } : {}),
  };
}

async function render(row: Row, db: DrainDeps['db']): Promise<Content> {
  const p = row.payload;
  const pre = p.rendered as RenderedEmail | undefined;
  if (pre && typeof pre.subject === 'string' && typeof pre.html === 'string') {
    return {
      rendered: {
        ...pre,
        headers: pre.headers ?? {},
        sender: pre.sender ?? 'alerts',
        text: pre.text ?? '',
      },
    };
  }
  try {
    if (isIssueAlertPayload(p)) {
      const sel = selectTemplate(p, await issueFacts(db, row));
      if (sel.kind === 'skip') return { skip: sel.reason };
      return { rendered: renderEmail(sel.template, sel.vars) };
    }
    if (typeof p.template !== 'string') return null;
    return { rendered: renderEmail(p.template as TemplateName, (p.vars ?? {}) as TemplateVars) };
  } catch {
    return null;
  }
}

/** Template variables of a queued row, for building burst digests from either payload shape. */
function rowVars(row: Row): TemplateVars {
  if (isIssueAlertPayload(row.payload)) {
    const p = row.payload;
    return { site_host: p.domain, issue_title: p.title, url_path: p.path ?? '/' };
  }
  return (row.payload.vars ?? {}) as TemplateVars;
}

export async function drainOutbox(deps: DrainDeps): Promise<DrainSummary> {
  const cfg: DrainConfig = { ...DEFAULT_DRAIN_CONFIG, ...deps.config };
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const { db } = deps;
  const t0 = now();
  const sum: DrainSummary = {
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    suppressed: 0,
    cancelled: 0,
    grouped: 0,
    emails: 0,
  };

  // Sweeper: expired leases go back to pending.
  await db.query(
    `update public.alerts_outbox set status = 'pending' where status = 'sending' and channel = 'email' and next_attempt_at <= $1::timestamptz`,
    [t0.toISOString()],
  );
  const claimed = (
    await db.query<Row>(
      `update public.alerts_outbox set status = 'sending', attempts = attempts + 1, next_attempt_at = $2::timestamptz
        where id in (select id from public.alerts_outbox
                      where status = 'pending' and channel = 'email' and next_attempt_at <= $1::timestamptz
                      order by next_attempt_at, created_at limit $3::int for update skip locked)
        returning id, org_id, site_id, issue_id, kind::text as kind, dedupe_key, payload, attempts, created_at`,
      [t0.toISOString(), new Date(t0.getTime() + cfg.leaseMs).toISOString(), cfg.claimLimit],
    )
  ).rows;
  sum.claimed = claimed.length;
  if (claimed.length === 0) return sum;

  const settle = async (
    ids: string[],
    status: 'sent' | 'failed' | 'suppressed' | 'pending',
    extra: { message?: string; at?: Date; patch?: Record<string, Json>; nextAttempt?: Date } = {},
  ): Promise<void> => {
    await db.query(
      `update public.alerts_outbox set status = $2::text::alert_status,
          provider_message_id = coalesce($3::text, provider_message_id),
          sent_at = case when $2::text = 'sent' then $4::timestamptz else sent_at end,
          next_attempt_at = coalesce($5::timestamptz, next_attempt_at),
          payload = payload || $6::jsonb
        where id = any($1::uuid[])`,
      [
        ids,
        status,
        extra.message ?? null,
        (extra.at ?? t0).toISOString(),
        extra.nextAttempt?.toISOString() ?? null,
        JSON.stringify(extra.patch ?? {}),
      ],
    );
  };

  // 1. Cancel rows whose issue was resolved while they waited too long.
  const issueIds = [...new Set(claimed.map((r) => r.issue_id).filter((x): x is string => !!x))];
  const resolved = new Set<string>();
  if (issueIds.length) {
    const r = await db.query<{ id: string }>(
      `select id from public.issues where id = any($1::uuid[]) and status = 'resolved'`,
      [issueIds],
    );
    for (const x of r.rows) resolved.add(x.id);
  }
  const live: Row[] = [];
  for (const row of claimed) {
    const age = t0.getTime() - new Date(row.created_at).getTime();
    const event = drainEventFor(row.payload);
    if (
      row.issue_id &&
      resolved.has(row.issue_id) &&
      age > cfg.staleCancelMs &&
      (row.kind === 'critical' || row.kind === 'warning' || row.kind === 'info') &&
      event !== 'resolved'
    ) {
      await settle([row.id], 'suppressed', {
        patch: { suppressed_reason: 'issue_resolved_while_queued' },
      });
      sum.cancelled++;
      continue;
    }
    live.push(row);
  }

  // 2. Cooldown: one email per issue per window unless severity increases.
  const afterCooldown: Row[] = [];
  for (const row of live) {
    const event = drainEventFor(row.payload);
    if (
      row.issue_id &&
      event !== 'reminder' &&
      (row.kind === 'critical' || row.kind === 'warning' || row.kind === 'info')
    ) {
      const mins =
        event === 'reappeared' ? cfg.cooldownMinutes.reappeared : cfg.cooldownMinutes.opened;
      const prior = await db.query<{ kind: string }>(
        `select kind::text as kind from public.alerts_outbox
          where issue_id = $1::uuid and id <> $2::uuid and channel = 'email' and status = 'sent'
            and coalesce(payload->>'event', 'opened') = any($4::text[]) and sent_at > $3::timestamptz`,
        [
          row.issue_id,
          row.id,
          new Date(t0.getTime() - mins * 60_000).toISOString(),
          rawEventsFor(event),
        ],
      );
      const maxPrior = Math.max(-1, ...prior.rows.map((p) => KIND_RANK[p.kind] ?? -1));
      if (maxPrior >= (KIND_RANK[row.kind] ?? 0)) {
        await settle([row.id], 'suppressed', { patch: { suppressed_reason: 'cooldown' } });
        sum.suppressed++;
        continue;
      }
    }
    afterCooldown.push(row);
  }

  // 3. Group: warnings/info per site (always when >1); criticals only when over the burst threshold.
  interface Unit {
    rows: Row[];
    template: TemplateName | null;
  }
  const units: Unit[] = [];
  const bySite = new Map<string, Row[]>();
  for (const row of afterCooldown) {
    const groupable = row.kind === 'warning' || row.kind === 'info' || row.kind === 'critical';
    if (!groupable || !row.site_id) {
      units.push({ rows: [row], template: null });
      continue;
    }
    const key = `${row.org_id}:${row.site_id}:${row.kind === 'critical' ? 'c' : 'w'}`;
    bySite.set(key, [...(bySite.get(key) ?? []), row]);
  }
  for (const [key, rows] of bySite) {
    const critical = key.endsWith(':c');
    const min = critical ? cfg.burstThreshold + 1 : 2;
    if (rows.length >= min) units.push({ rows, template: 'warning_digest_burst' });
    else for (const r of rows) units.push({ rows: [r], template: null });
  }

  // Volume counters (sent in the trailing 24 h), kept in memory as we send.
  const since = new Date(t0.getTime() - 86_400_000).toISOString();
  const counters = new Map<string, number>();
  const counter = async (scope: 'site' | 'org' | 'orgc', row: Row): Promise<number> => {
    const k = `${scope}:${scope === 'site' ? row.site_id : row.org_id}`;
    if (!counters.has(k)) {
      const r = await db.query<{ n: number }>(
        scope === 'site'
          ? `select count(*)::int n from public.alerts_outbox where site_id = $1::uuid and channel='email' and status='sent' and sent_at > $2::timestamptz and kind <> 'critical'`
          : scope === 'org'
            ? `select count(*)::int n from public.alerts_outbox where org_id = $1::uuid and channel='email' and status='sent' and sent_at > $2::timestamptz and kind <> 'critical'`
            : `select count(*)::int n from public.alerts_outbox where org_id = $1::uuid and channel='email' and status='sent' and sent_at > $2::timestamptz and kind = 'critical'`,
        [scope === 'site' ? row.site_id : row.org_id, since],
      );
      counters.set(k, r.rows[0]?.n ?? 0);
    }
    return counters.get(k) ?? 0;
  };
  const bump = (scope: 'site' | 'org' | 'orgc', row: Row): void => {
    const k = `${scope}:${scope === 'site' ? row.site_id : row.org_id}`;
    counters.set(k, (counters.get(k) ?? 0) + 1);
  };

  let lastSend = 0;
  const gap = Math.ceil(1000 / Math.max(1, cfg.maxPerSecond));

  for (const unit of units) {
    const sorted = [...unit.rows].sort((a, b) => (a.id < b.id ? -1 : 1));
    const lead = sorted[0]!;
    const ids = sorted.map((r) => r.id);
    const critical = lead.kind === 'critical';

    // 4. Volume caps. Critical has its own, higher org cap.
    const capped = critical
      ? (await counter('orgc', lead)) >= cfg.orgCriticalDailyCap
      : (lead.site_id && (await counter('site', lead)) >= cfg.siteDailyCap) ||
        (await counter('org', lead)) >= cfg.orgDailyCap;
    if (capped && lead.kind !== 'system') {
      await settle(ids, 'suppressed', { patch: { suppressed_reason: 'volume_cap' } });
      sum.suppressed += ids.length;
      continue;
    }

    // 5. Content.
    let rendered: RenderedEmail | null = null;
    if (unit.template) {
      const issues = await db.query<{ id: string; title: string; severity: string }>(
        `select id, title, severity::text as severity from public.issues where id = any($1::uuid[])`,
        [sorted.map((r) => r.issue_id).filter((x): x is string => !!x)],
      );
      const first = rowVars(lead);
      const counts = { critical: 0, warning: 0, info: 0 };
      for (const i of issues.rows) counts[i.severity as keyof typeof counts]++;
      rendered = renderEmail('warning_digest_burst', {
        site_host: first.site_host,
        site_id: lead.site_id,
        count: sorted.length,
        counts,
        issues: sorted.map((r) => {
          const v = rowVars(r);
          return { title: v.issue_title, severity: r.kind, url_path: v.url_path };
        }),
      });
    } else {
      const content = await render(lead, db);
      if (content && 'skip' in content) {
        await settle(ids, 'suppressed', { patch: { suppressed_reason: content.skip } });
        sum.suppressed += ids.length;
        continue;
      }
      rendered = content?.rendered ?? null;
    }
    if (!rendered) {
      await settle(ids, 'failed', { patch: { error: 'unrenderable_payload' } });
      sum.failed += ids.length;
      continue;
    }

    // 6. Recipients and suppression.
    const extraTo = Array.isArray(lead.payload.to) ? (lead.payload.to as string[]) : [];
    // `only_to` (invitations): the message goes to the listed addresses and never to the org's owners or admins.
    const all =
      lead.payload.only_to === true
        ? [...new Set(extraTo.map((e) => e.toLowerCase()))]
        : await resolveRecipientEmails(
            db,
            deps.lookupEmails,
            lead.org_id,
            lead.site_id,
            lead.kind,
            extraTo,
          );
    const blocked = await deps.suppressions.suppressed(all);
    const to = all.filter((e) => !blocked.has(e));
    if (to.length === 0) {
      await settle(ids, 'suppressed', {
        patch: { suppressed_reason: all.length === 0 ? 'no_recipients' : 'address_suppressed' },
      });
      sum.suppressed += ids.length;
      continue;
    }

    // 7. Send (one message per recipient; key = outbox id, suffixed only when there are several recipients).
    const from =
      rendered.sender === 'digest'
        ? cfg.fromDigest
        : rendered.sender === 'account'
          ? cfg.fromAccount
          : cfg.fromAlerts;
    let providerId: string | undefined;
    let retryable = false;
    let retryAfterMs = 0;
    let anyOk = false;
    let lastError = '';
    for (const email of to) {
      const wait = lastSend + gap - now().getTime();
      if (lastSend && wait > 0) await sleep(wait);
      lastSend = now().getTime();
      const msg: EmailMessage = {
        from,
        to: email,
        replyTo: cfg.replyTo,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        headers: rendered.headers,
        idempotencyKey: to.length === 1 ? lead.id : `${lead.id}:${email}`,
      };
      const res = await deps.mailer.send(msg);
      sum.emails++;
      if (res.ok) {
        anyOk = true;
        providerId ??= res.id;
      } else {
        lastError = `${res.status}:${res.error}`;
        if (res.retryable) {
          retryable = true;
          retryAfterMs = Math.max(retryAfterMs, res.retryAfterMs ?? 0);
        }
      }
    }

    const attempts = Math.max(...sorted.map((r) => r.attempts));
    if (retryable && attempts < cfg.maxAttempts) {
      const delay = Math.max(backoffFor(attempts, cfg), retryAfterMs);
      await settle(ids, 'pending', {
        nextAttempt: new Date(t0.getTime() + delay),
        patch: { last_error: lastError },
      });
      sum.retried += ids.length;
    } else if (!anyOk) {
      await settle(ids, 'failed', { patch: { last_error: lastError } });
      sum.failed += ids.length;
      deps.onOperatorAlert?.(`alert ${lead.id} failed: ${lastError}`);
    } else {
      await settle([lead.id], 'sent', { message: providerId });
      if (sorted.length > 1) {
        await settle(ids.slice(1), 'sent', {
          message: providerId,
          patch: { merged_into: lead.id },
        });
        sum.grouped += ids.length - 1;
      }
      sum.sent += ids.length;
      bump(critical ? 'orgc' : 'org', lead);
      if (!critical) bump('site', lead);
    }
  }
  return sum;
}
