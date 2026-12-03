/**
 * Resend (Svix) webhook handler: verify the signature on the raw body, dedupe on svix-id, then
 * suppress bounced/complained addresses and mark the matching outbox row.
 * Svix headers and algorithm: https://resend.com/docs/webhooks/verify-webhooks-requests (verify header names).
 * Event payload: { type, created_at, data: { email_id, to: string[], bounce?: { type } } } (verify bounce.type values).
 */
import { markWebhookProcessed, recordWebhookEvent } from '@/lib/db/billing';
import { enqueueAlert } from '@/lib/db/engine';
import type { Json } from '@/lib/db/types';
import type { Queryable } from '@/lib/db/queryable';
import { SVIX_HEADERS, verifySignedWebhook, type HeaderReader } from './signature';
import type { SuppressionStore } from './types';

export interface ResendWebhookDeps {
  /** Engine-role connection (webhook_events and alerts_outbox are engine-writable). */
  db: Queryable;
  suppressions: SuppressionStore;
  secret: string | undefined;
  now?: () => Date;
}

export interface WebhookResponse {
  status: number;
  body: { ok: boolean; result?: string };
}

interface ResendEvent {
  type?: string;
  data?: { email_id?: string; to?: string[] | string; bounce?: { type?: string } };
}

export async function handleResendWebhook(
  deps: ResendWebhookDeps,
  req: { rawBody: string; headers: HeaderReader },
): Promise<WebhookResponse> {
  if (!deps.secret) return { status: 500, body: { ok: false, result: 'not_configured' } };
  const v = verifySignedWebhook({
    rawBody: req.rawBody,
    headers: req.headers,
    names: SVIX_HEADERS,
    secrets: [deps.secret],
    now: (deps.now ?? (() => new Date()))(),
  });
  if (!v.ok) return { status: 401, body: { ok: false, result: v.reason } };

  let evt: ResendEvent;
  try {
    evt = JSON.parse(req.rawBody) as ResendEvent;
  } catch {
    return { status: 400, body: { ok: false, result: 'bad_json' } };
  }
  const type = typeof evt.type === 'string' ? evt.type : 'unknown';
  const first = await recordWebhookEvent(deps.db, {
    provider: 'resend',
    id: v.id,
    type,
    payload: evt as Json,
  });
  if (!first) return { status: 200, body: { ok: true, result: 'duplicate' } };

  try {
    const data = evt.data ?? {};
    const addrs = (Array.isArray(data.to) ? data.to : data.to ? [data.to] : []).filter(
      (x): x is string => typeof x === 'string',
    );
    const emailId = typeof data.email_id === 'string' ? data.email_id : null;
    if (type === 'email.bounced' || type === 'email.complained' || type === 'email.suppressed') {
      const hardBounce =
        type !== 'email.bounced' || (data.bounce?.type ?? 'Permanent') === 'Permanent';
      if (hardBounce) {
        const reason =
          type === 'email.bounced'
            ? 'bounce'
            : type === 'email.complained'
              ? 'complaint'
              : 'suppressed';
        for (const a of addrs) await deps.suppressions.add(a, reason, `resend:${v.id}`);
      }
      if (emailId) {
        const rows = await deps.db.query<{ id: string; org_id: string; site_id: string | null }>(
          `update public.alerts_outbox set status = 'suppressed', payload = payload || $2::jsonb
            where provider_message_id = $1::text and channel = 'email' returning id, org_id, site_id`,
          [emailId, JSON.stringify({ suppressed_reason: type.slice('email.'.length) })],
        );
        for (const r of rows.rows) {
          // in-app banner for the org owner: "Alerts to name@example.com are paused"
          await enqueueAlert(deps.db, {
            orgId: r.org_id,
            siteId: r.site_id,
            channel: 'in_app',
            kind: 'system',
            dedupeKey: `resend-suppression:${v.id}:${r.id}`,
            payload: {
              title: 'Alert emails paused',
              body: `Alerts to ${addrs.join(', ')} are paused: ${type.slice(6)}.`,
            },
          });
        }
      }
    } else if (type === 'email.failed' && emailId) {
      await deps.db.query(
        `update public.alerts_outbox set status = 'failed' where provider_message_id = $1::text and channel = 'email'`,
        [emailId],
      );
    }
    // delivered / delivery_delayed / opened / clicked: ledger only (alert_status has no delivered value).
    await markWebhookProcessed(deps.db, 'resend', v.id);
    return { status: 200, body: { ok: true, result: 'processed' } };
  } catch {
    await markWebhookProcessed(deps.db, 'resend', v.id, 'handler_error');
    return { status: 500, body: { ok: false, result: 'error' } };
  }
}
