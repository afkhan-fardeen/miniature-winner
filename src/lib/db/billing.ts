/** Billing-role repository: only the verified Polar webhook handler may call these (entitlements come ONLY from here). */
import { one, type Queryable } from './queryable';
import type { EntitlementState, Json, PlanTier } from './types';

/**
 * Records a provider event id. Returns true the first time, false for a replay (acknowledge and ignore).
 * Call this inside the same transaction as the work it guards so a crash re-delivers cleanly.
 */
export async function recordWebhookEvent(
  db: Queryable,
  e: { provider: 'polar' | 'resend'; id: string; type: string; payload?: Json },
): Promise<boolean> {
  const r = await one<{ id: string }>(
    db,
    `insert into public.webhook_events (id, provider, type, payload) values ($1::text, $2::text, $3::text, $4::jsonb)
     on conflict (provider, id) do nothing returning id`,
    [e.id, e.provider, e.type, JSON.stringify(e.payload ?? null)],
  );
  return r !== null;
}

export async function markWebhookProcessed(
  db: Queryable,
  provider: 'polar' | 'resend',
  id: string,
  error?: string,
): Promise<void> {
  await db.query(
    `update public.webhook_events set processed_at = now(), status = case when $3::text is null then 'processed' else 'failed' end,
       error = left($3::text, 1000) where provider = $1::text and id = $2::text`,
    [provider, id, error ?? null],
  );
}

/** Grants plan limits (BRIEF D7) to an org; downgrades start a 7-day history grace automatically. */
export async function applyPlan(
  db: Queryable,
  orgId: string,
  plan: PlanTier,
  subscriptionId: string,
  state: EntitlementState = 'active',
): Promise<void> {
  await db.query(
    'select public.apply_plan($1::uuid, $2::plan_tier, $3::text, $4::entitlement_state)',
    [orgId, plan, subscriptionId, state],
  );
}

export async function upsertSubscription(
  db: Queryable,
  s: {
    orgId: string;
    polarCustomerId?: string | null;
    polarSubscriptionId: string;
    plan: PlanTier;
    status: string;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
  },
): Promise<void> {
  await db.query(
    `insert into public.subscriptions (org_id, polar_customer_id, polar_subscription_id, plan, status, current_period_end, cancel_at_period_end)
     values ($1::uuid, $2::text, $3::text, $4::plan_tier, $5::text, $6::timestamptz, $7::boolean)
     on conflict (polar_subscription_id) do update set plan = excluded.plan, status = excluded.status,
       current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
       polar_customer_id = coalesce(excluded.polar_customer_id, public.subscriptions.polar_customer_id)`,
    [
      s.orgId,
      s.polarCustomerId ?? null,
      s.polarSubscriptionId,
      s.plan,
      s.status,
      s.currentPeriodEnd ?? null,
      s.cancelAtPeriodEnd ?? false,
    ],
  );
}
