/**
 * Verified Polar webhook handler: the ONLY code path that writes subscriptions/entitlements.
 * Order: signature (raw body, 5 min tolerance) -> parse -> ledger insert (replay protection) -> process -> commit.
 * Processing is one transaction, so a crash re-delivers cleanly. Ordering: events older than the newest processed
 * subscription event (by data.modified_at, kept in the ledger payload) are ignored.
 * Signature scheme verified against Polar docs: Standard Webhooks, webhook-id/-timestamp/-signature.
 */
import { applyPlan, recordWebhookEvent, upsertSubscription } from '@/lib/db/billing';
import type { Queryable } from '@/lib/db/queryable';
import type { EntitlementState, Json, PlanTier } from '@/lib/db/types';
import {
  STANDARD_HEADERS,
  verifySignedWebhook,
  type HeaderReader,
} from '@/lib/notifications/signature';
import { planForProduct, type ProductMap } from './plans';
import type { WithTransaction } from './tx';

export interface BillingNotice {
  orgId: string;
  template: 'payment_failed' | 'access_restricted';
  reason: 'past_due' | 'revoked' | 'canceled' | 'downgraded';
  dedupeKey: string;
  plan?: PlanTier;
  previousPlan?: PlanTier;
}

export interface PolarWebhookDeps {
  /** One or more accepted secrets (rotation). */
  secrets: string[];
  withTransaction: WithTransaction;
  products: ProductMap;
  now?: () => Date;
  /** Called after commit. Failures are swallowed: the event is already recorded as processed. */
  notify?: (n: BillingNotice) => Promise<void>;
  operatorAlert?: (message: string) => void;
}

export interface PolarWebhookResponse {
  status: number;
  body: { ok: boolean; result?: string };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const s = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

type Outcome = 'applied' | 'ignored' | 'stale' | 'quarantined';

async function resolveOrg(
  tx: Queryable,
  data: Obj,
  subscriptionId: string | null,
): Promise<string | null> {
  // A known subscription is authoritative: payload ids can never move it to another org.
  if (subscriptionId) {
    const r = await tx.query<{ org_id: string }>(
      'select org_id from public.subscriptions where polar_subscription_id = $1::text',
      [subscriptionId],
    );
    if (r.rows[0]) return r.rows[0].org_id;
  }
  const customer = obj(data.customer);
  const candidates = [s(customer.external_id), s(data.external_id), s(obj(data.metadata).org_id)];
  for (const c of candidates) {
    if (c && UUID.test(c)) {
      const r = await tx.query<{ id: string }>('select id from public.orgs where id = $1::uuid', [
        c,
      ]);
      if (r.rows[0]) return r.rows[0].id;
    }
  }
  return null;
}

async function setLedger(
  tx: Queryable,
  id: string,
  status: 'processed' | 'ignored',
  error?: string,
): Promise<void> {
  await tx.query(
    `update public.webhook_events set status = $2::text, processed_at = now(), error = $3::text
      where provider = 'polar' and id = $1::text`,
    [id, status, error ?? null],
  );
}

async function process(
  tx: Queryable,
  deps: PolarWebhookDeps,
  eventId: string,
  type: string,
  data: Obj,
  notices: BillingNotice[],
): Promise<{ outcome: Outcome; error?: string }> {
  if (type.startsWith('subscription.')) {
    const subId = s(data.id);
    const productId = s(data.product_id) ?? s(obj(data.product).id);
    const modifiedAt = s(data.modified_at);
    if (!subId) return { outcome: 'ignored', error: 'missing_subscription_id' };
    const orgId = await resolveOrg(tx, data, subId);
    if (!orgId) {
      deps.operatorAlert?.(`polar ${type}: no organisation for subscription ${subId}`);
      return { outcome: 'quarantined', error: 'unknown_customer' };
    }
    if (modifiedAt) {
      const newer = await tx.query<{ n: number }>(
        `select count(*)::int as n from public.webhook_events
          where provider = 'polar' and status = 'processed' and type like 'subscription.%'
            and id <> $1::text and payload->'data'->>'id' = $2::text
            and (payload->'data'->>'modified_at')::timestamptz > $3::timestamptz`,
        [eventId, subId, modifiedAt],
      );
      if ((newer.rows[0]?.n ?? 0) > 0) return { outcome: 'stale', error: 'older_than_applied' };
    }
    const plan = planForProduct(deps.products, productId);
    const status = s(data.status) ?? 'unknown';
    const periodEnd = s(data.current_period_end);
    const customerId = s(data.customer_id) ?? s(obj(data.customer).id);
    const cancelFlag = data.cancel_at_period_end === true;

    const existing = await tx.query<{ plan: PlanTier }>(
      'select plan::text as plan from public.entitlements where org_id = $1::uuid',
      [orgId],
    );
    const prevPlan = existing.rows[0]?.plan;
    const ent = await tx.query<{ source_subscription_id: string | null }>(
      'select source_subscription_id from public.entitlements where org_id = $1::uuid',
      [orgId],
    );
    const owns =
      !ent.rows[0] ||
      ent.rows[0].source_subscription_id === subId ||
      !ent.rows[0].source_subscription_id;

    // Which entitlement state does this event imply?
    let target: EntitlementState | null = null;
    switch (type) {
      case 'subscription.active':
        target = 'active';
        break;
      case 'subscription.past_due':
        target = 'grace';
        break;
      case 'subscription.revoked':
        target = 'restricted';
        break;
      case 'subscription.created':
      case 'subscription.updated':
      case 'subscription.canceled':
      case 'subscription.uncanceled':
      case 'subscription.cycled':
        // status in the payload is authoritative for reconcile-style events
        target =
          status === 'active'
            ? 'active'
            : status === 'trialing'
              ? 'trialing'
              : status === 'past_due'
                ? 'grace'
                : status === 'canceled' || status === 'unpaid' || status === 'incomplete_expired'
                  ? 'restricted'
                  : null;
        if (type === 'subscription.created' && status !== 'active' && status !== 'trialing')
          target = null;
        // created never grants by itself unless it already arrives active (e.g. reordered delivery)
        break;
      default:
        return { outcome: 'ignored', error: 'unhandled_subscription_event' };
    }

    if (!plan) {
      deps.operatorAlert?.(`polar ${type}: unknown product ${productId ?? 'none'}`);
      return { outcome: 'ignored', error: 'unknown_product' };
    }
    await upsertSubscription(tx, {
      orgId,
      polarCustomerId: customerId,
      polarSubscriptionId: subId,
      plan,
      status,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd:
        type === 'subscription.uncanceled'
          ? false
          : type === 'subscription.canceled'
            ? true
            : cancelFlag,
    });
    if (target === 'active' || target === 'trialing' || target === 'grace') {
      await applyPlan(tx, orgId, plan, subId, target);
      if (target === 'grace') {
        notices.push({
          orgId,
          template: 'payment_failed',
          reason: 'past_due',
          dedupeKey: `billing:${eventId}`,
          plan,
        });
      }
      if ((target === 'active' || target === 'trialing') && prevPlan && prevPlan !== plan) {
        const order: PlanTier[] = ['starter', 'growth', 'scale'];
        if (order.indexOf(plan) < order.indexOf(prevPlan)) {
          notices.push({
            orgId,
            template: 'access_restricted',
            reason: 'downgraded',
            dedupeKey: `billing:${eventId}`,
            plan,
            previousPlan: prevPlan,
          });
        }
      }
    } else if (target === 'restricted' && owns) {
      await applyPlan(tx, orgId, plan, subId, 'restricted');
      notices.push({
        orgId,
        template: 'access_restricted',
        reason: 'revoked',
        dedupeKey: `billing:${eventId}`,
        plan,
      });
    }
    return { outcome: 'applied' };
  }

  if (type === 'order.paid') {
    // A paid order during grace returns the org to active.
    const subId = s(data.subscription_id) ?? s(obj(data.subscription).id);
    if (!subId) return { outcome: 'ignored', error: 'order_without_subscription' };
    const orgId = await resolveOrg(tx, data, subId);
    if (!orgId) {
      deps.operatorAlert?.(`polar order.paid: no organisation for subscription ${subId}`);
      return { outcome: 'quarantined', error: 'unknown_customer' };
    }
    const sub = await tx.query<{ plan: PlanTier }>(
      'select plan::text as plan from public.subscriptions where polar_subscription_id = $1::text',
      [subId],
    );
    const ent = await tx.query<{ state: string; source_subscription_id: string | null }>(
      'select state::text as state, source_subscription_id from public.entitlements where org_id = $1::uuid',
      [orgId],
    );
    if (
      sub.rows[0] &&
      ent.rows[0]?.state === 'grace' &&
      ent.rows[0].source_subscription_id === subId
    ) {
      await applyPlan(tx, orgId, sub.rows[0].plan, subId, 'active');
      return { outcome: 'applied' };
    }
    return { outcome: 'ignored', error: 'no_state_change' };
  }

  if (type === 'customer.deleted') {
    deps.operatorAlert?.('polar customer.deleted received');
    return { outcome: 'ignored', error: 'operator_review' };
  }
  // checkout.*, benefit.*, order.created/updated/refunded, customer.state_changed: audit only, never entitlements.
  return { outcome: 'ignored', error: 'audit_only' };
}

export async function handlePolarWebhook(
  deps: PolarWebhookDeps,
  req: { rawBody: string; headers: HeaderReader },
): Promise<PolarWebhookResponse> {
  const now = (deps.now ?? (() => new Date()))();
  // 1. Signature first: nothing touches the database or logs the body before this passes.
  const v = verifySignedWebhook({
    rawBody: req.rawBody,
    headers: req.headers,
    names: STANDARD_HEADERS,
    secrets: deps.secrets,
    legacyPolarScheme: true,
    now,
  });
  if (!v.ok) return { status: 401, body: { ok: false, result: v.reason } };

  let evt: Obj;
  try {
    evt = obj(JSON.parse(req.rawBody));
  } catch {
    return { status: 400, body: { ok: false, result: 'bad_json' } };
  }
  const type = s(evt.type);
  if (!type) return { status: 400, body: { ok: false, result: 'missing_type' } };
  try {
    const result = await applyVerifiedPolarEvent(deps, { id: v.id, type, data: obj(evt.data) });
    return { status: 200, body: { ok: true, result } };
  } catch {
    // transaction rolled back, ledger row gone: Polar retries with the same webhook-id
    return { status: 500, body: { ok: false, result: 'error' } };
  }
}

/**
 * Ledger insert, processing and commit for an event whose authenticity was already established: either a verified
 * webhook signature, or (nightly reconciliation) a subscription object read directly from the Polar API with our
 * own access token. Idempotent per `id`. Throws on database errors so the caller can retry.
 */
export async function applyVerifiedPolarEvent(
  deps: Pick<PolarWebhookDeps, 'withTransaction' | 'products' | 'notify' | 'operatorAlert'>,
  event: { id: string; type: string; data: Record<string, unknown> },
): Promise<string> {
  const notices: BillingNotice[] = [];
  const { id, type, data } = event;
  const result = await deps.withTransaction(async (tx) => {
    const first = await recordWebhookEvent(tx, {
      provider: 'polar',
      id,
      type,
      payload: { type, data: data as Json },
    });
    if (!first) {
      const row = await tx.query<{ status: string }>(
        `select status from public.webhook_events where provider = 'polar' and id = $1::text`,
        [id],
      );
      if (row.rows[0]?.status === 'processed' || row.rows[0]?.status === 'ignored')
        return 'duplicate';
    }
    const r = await process(tx, deps as PolarWebhookDeps, id, type, data, notices);
    await setLedger(tx, id, r.outcome === 'applied' ? 'processed' : 'ignored', r.error);
    return r.outcome;
  });
  for (const n of notices) {
    try {
      await deps.notify?.(n);
    } catch {
      /* event already committed; operator sees missing mail via outbox monitoring */
    }
  }
  return result;
}
