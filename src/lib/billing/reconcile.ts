/**
 * Nightly Polar reconciliation (08-notifications-billing.md). It repairs missed or out-of-order webhooks by reading
 * subscription objects straight from the Polar API (our own access token over TLS) and feeding them through the SAME
 * code path as verified webhooks (`applyVerifiedPolarEvent`), so unknown products and unknown customers are ignored or
 * quarantined, older data never overwrites newer data, and nothing grants access on uncertainty.
 *
 * Fail closed: any API error, malformed page or missing configuration changes nothing and is recorded. We only ever
 * act when Polar clearly states a status; a subscription Polar cannot find is reported, never revoked.
 * Runs as the `billing` role (its pool is passed in); the once-a-day marker is kept by the caller (engine role).
 */
import type { Queryable } from '@/lib/db/queryable';
import type { BillingNotice } from './webhook';
import { applyVerifiedPolarEvent } from './webhook';
import { planForProduct, type ProductMap } from './plans';
import type { WithTransaction } from './tx';

type Obj = Record<string, unknown>;

export interface PolarReader {
  /** One page (1-based) of active subscriptions. */
  listActive(page: number): Promise<{ items: Obj[]; maxPage: number }>;
  /** A subscription by id, or null when Polar answers 404. Throws on any other failure. */
  get(id: string): Promise<Obj | null>;
}

/** Read-only Polar client (GET /v1/subscriptions/). Field names follow the Polar API reference (verify before launch). */
export class HttpPolarReader implements PolarReader {
  constructor(private readonly opts: { accessToken: string; sandbox?: boolean }) {}
  private get base() {
    return this.opts.sandbox ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  }
  private async getJson(path: string): Promise<{ status: number; json: unknown }> {
    // eslint-disable-next-line no-restricted-syntax -- fixed Polar API host with our own bearer token, not a merchant URL
    const res = await fetch(`${this.base}${path}`, {
      headers: { Authorization: `Bearer ${this.opts.accessToken}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return { status: 404, json: null };
    if (!res.ok) throw new Error(`polar_${res.status}`);
    return { status: res.status, json: await res.json() };
  }
  async listActive(page: number) {
    const { json } = await this.getJson(`/v1/subscriptions/?active=true&limit=100&page=${page}`);
    const j = json as { items?: unknown; pagination?: { max_page?: number } };
    if (!Array.isArray(j.items)) throw new Error('polar_bad_page');
    return { items: j.items as Obj[], maxPage: Number(j.pagination?.max_page ?? 1) || 1 };
  }
  async get(id: string) {
    if (!/^[\w-]{1,100}$/.test(id)) return null;
    const { status, json } = await this.getJson(`/v1/subscriptions/${id}`);
    return status === 404 ? null : (json as Obj);
  }
}

export interface ReconcileSummary {
  ok: boolean;
  error?: string;
  seen: number;
  drifted: number;
  applied: number;
  ignored: number;
  missingAtPolar: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const ACTIVEISH = ['active', 'trialing', 'past_due'];

export async function reconcilePolar(deps: {
  db: Queryable;
  polar: PolarReader;
  products: ProductMap;
  withTransaction: WithTransaction;
  notify?: (n: BillingNotice) => Promise<void>;
  operatorAlert?: (message: string) => void;
  maxPages?: number;
  maxMissingLookups?: number;
  deadlineMs?: number;
  now?: () => number;
}): Promise<ReconcileSummary> {
  const now = deps.now ?? Date.now;
  const stopAt = now() + (deps.deadlineMs ?? 25_000);
  const sum: ReconcileSummary = {
    ok: true,
    seen: 0,
    drifted: 0,
    applied: 0,
    ignored: 0,
    missingAtPolar: 0,
  };
  const day = new Date(now()).toISOString().slice(0, 10);
  if (Object.values(deps.products).every((l) => l.length === 0))
    return { ...sum, ok: false, error: 'products_not_configured' };

  try {
    const ours = await deps.db.query<{
      id: string;
      status: string;
      plan: string;
      ent_state: string | null;
      ent_plan: string | null;
      ent_source: string | null;
    }>(
      `select s.polar_subscription_id as id, s.status, s.plan::text as plan,
              e.state::text as ent_state, e.plan::text as ent_plan, e.source_subscription_id as ent_source
         from public.subscriptions s left join public.entitlements e on e.org_id = s.org_id`,
    );
    const known = new Map(ours.rows.map((r) => [r.id, r]));
    const seenAtPolar = new Set<string>();

    const feed = async (sub: Obj): Promise<void> => {
      const id = str(sub.id);
      if (!id) return;
      const status = str(sub.status) ?? 'unknown';
      const product = str(sub.product_id) ?? str((sub.product as Obj | undefined)?.id);
      const plan = planForProduct(deps.products, product);
      const mine = known.get(id);
      const live = status === 'active' || status === 'trialing';
      const drift =
        !mine ||
        mine.status !== status ||
        (plan !== null && mine.plan !== plan) ||
        (live &&
          mine.ent_source === id &&
          (!['active', 'trialing'].includes(mine.ent_state ?? '') || mine.ent_plan !== plan));
      if (!drift) return;
      sum.drifted++;
      const modified = str(sub.modified_at) ?? str(sub.started_at) ?? day;
      const out = await applyVerifiedPolarEvent(
        {
          withTransaction: deps.withTransaction,
          products: deps.products,
          ...(deps.notify ? { notify: deps.notify } : {}),
          ...(deps.operatorAlert ? { operatorAlert: deps.operatorAlert } : {}),
        },
        {
          id: `reconcile:${id}:${modified}:${status}`,
          type: 'subscription.updated',
          data: sub,
        },
      );
      if (out === 'applied') sum.applied++;
      else sum.ignored++;
    };

    const maxPages = deps.maxPages ?? 20;
    for (let page = 1; page <= maxPages; page++) {
      if (now() > stopAt) throw new Error('deadline');
      const { items, maxPage } = await deps.polar.listActive(page);
      for (const sub of items) {
        const id = str(sub.id);
        if (id) seenAtPolar.add(id);
        sum.seen++;
        await feed(sub);
      }
      if (page >= maxPage) break;
    }

    // Subscriptions we think are live that Polar no longer lists as active: ask Polar directly, report if it cannot find them.
    let lookups = 0;
    for (const r of ours.rows) {
      if (seenAtPolar.has(r.id) || !ACTIVEISH.includes(r.status)) continue;
      if (lookups++ >= (deps.maxMissingLookups ?? 50) || now() > stopAt) break;
      const sub = await deps.polar.get(r.id);
      if (!sub) {
        sum.missingAtPolar++;
        deps.operatorAlert?.(`polar reconcile: subscription ${r.id} not found at Polar`);
        continue;
      }
      sum.seen++;
      await feed(sub);
    }
    return sum;
  } catch (e) {
    return { ...sum, ok: false, error: e instanceof Error ? e.message.slice(0, 120) : 'error' };
  }
}
