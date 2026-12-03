/**
 * Polar API client behind an interface (checkout session and customer portal session).
 * Endpoints: POST /v1/checkouts/ and POST /v1/customer-sessions/. Sandbox host: sandbox-api.polar.sh.
 * Field names (products[], external_customer_id, success_url, customer_ip_address, metadata) follow the 08 plan
 * and Polar checkout docs; confirm against the API reference before launch (verify).
 * Nothing here changes entitlements: that happens only in the verified webhook handler.
 */
import type { MemberRole, PlanTier } from '@/lib/db/types';
import { APP_URL } from '@/emails';
import { productForPlan, type ProductMap } from './plans';

export interface PolarClient {
  createCheckout(input: {
    productId: string;
    externalCustomerId: string;
    customerEmail?: string;
    customerIp?: string;
    successUrl: string;
    metadata: Record<string, string>;
  }): Promise<{ id: string; url: string }>;
  createCustomerSession(input: {
    externalCustomerId: string;
    returnUrl: string;
  }): Promise<{ portalUrl: string }>;
}

export class HttpPolarClient implements PolarClient {
  constructor(
    private readonly opts: { accessToken: string; sandbox?: boolean; fetchImpl?: typeof fetch },
  ) {}
  private get base(): string {
    return this.opts.sandbox ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  }
  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await (this.opts.fetchImpl ?? fetch)(`${this.base}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.opts.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`polar_${res.status}`);
    return (await res.json()) as T;
  }
  async createCheckout(i: Parameters<PolarClient['createCheckout']>[0]) {
    const r = await this.post<{ id: string; url: string }>('/v1/checkouts/', {
      products: [i.productId],
      external_customer_id: i.externalCustomerId,
      ...(i.customerEmail ? { customer_email: i.customerEmail } : {}),
      ...(i.customerIp ? { customer_ip_address: i.customerIp } : {}),
      success_url: i.successUrl,
      metadata: i.metadata,
    });
    return { id: r.id, url: r.url };
  }
  async createCustomerSession(i: Parameters<PolarClient['createCustomerSession']>[0]) {
    const r = await this.post<{ customer_portal_url: string }>('/v1/customer-sessions/', {
      external_customer_id: i.externalCustomerId,
      return_url: i.returnUrl,
    });
    return { portalUrl: r.customer_portal_url };
  }
}

export class BillingAuthError extends Error {}

export interface Actor {
  userId: string;
  role: MemberRole;
  /** Org the actor's membership was verified for; must equal the target org. */
  orgId: string;
}

function assertOwner(actor: Actor, orgId: string): void {
  if (actor.orgId !== orgId || actor.role !== 'owner') throw new BillingAuthError('owner_required');
}

/** Server-action entry point: only an owner of that org may start checkout. Returns the Polar URL to redirect to. */
export async function startCheckout(
  deps: { polar: PolarClient; products: ProductMap },
  input: { actor: Actor; orgId: string; plan: PlanTier; email?: string; ip?: string },
): Promise<{ url: string }> {
  assertOwner(input.actor, input.orgId);
  const productId = productForPlan(deps.products, input.plan);
  if (!productId) throw new Error('plan_not_configured');
  const c = await deps.polar.createCheckout({
    productId,
    externalCustomerId: input.orgId,
    customerEmail: input.email,
    customerIp: input.ip,
    successUrl: `${APP_URL}/settings/billing?checkout=success`,
    metadata: { org_id: input.orgId, plan: input.plan },
  });
  return { url: c.url };
}

export async function openCustomerPortal(
  deps: { polar: PolarClient },
  input: { actor: Actor; orgId: string },
): Promise<{ url: string }> {
  assertOwner(input.actor, input.orgId);
  const s = await deps.polar.createCustomerSession({
    externalCustomerId: input.orgId,
    returnUrl: `${APP_URL}/settings/billing`,
  });
  return { url: s.portalUrl };
}
