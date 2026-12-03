/** Test doubles and signing helpers for Polar. */
import { createHmac } from 'node:crypto';
import type { PolarClient } from './polar';

export class FakePolarClient implements PolarClient {
  readonly checkouts: Parameters<PolarClient['createCheckout']>[0][] = [];
  readonly sessions: Parameters<PolarClient['createCustomerSession']>[0][] = [];
  async createCheckout(i: Parameters<PolarClient['createCheckout']>[0]) {
    this.checkouts.push(i);
    return {
      id: `chk_${this.checkouts.length}`,
      url: `https://sandbox.polar.sh/checkout/chk_${this.checkouts.length}`,
    };
  }
  async createCustomerSession(i: Parameters<PolarClient['createCustomerSession']>[0]) {
    this.sessions.push(i);
    return { portalUrl: 'https://sandbox.polar.sh/portal/test' };
  }
}

/** Builds a validly signed Polar webhook request (Standard Webhooks, new key scheme unless `legacy`). */
export function signedPolarRequest(opts: {
  secret: string;
  eventId: string;
  body: unknown;
  timestampSec: number;
  legacy?: boolean;
}): { rawBody: string; headers: Headers } {
  const rawBody = JSON.stringify(opts.body);
  const key = opts.legacy
    ? Buffer.from(opts.secret, 'utf8')
    : Buffer.from(opts.secret.replace(/^whsec_/, ''), 'base64');
  const sig = createHmac('sha256', key)
    .update(`${opts.eventId}.${opts.timestampSec}.${rawBody}`)
    .digest('base64');
  return {
    rawBody,
    headers: new Headers({
      'webhook-id': opts.eventId,
      'webhook-timestamp': String(opts.timestampSec),
      'webhook-signature': `v1,${sig}`,
    }),
  };
}
