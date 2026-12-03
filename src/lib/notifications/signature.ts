/**
 * Standard Webhooks / Svix signature verification (shared by the Polar and Resend webhooks).
 * Signed content is `{id}.{timestamp}.{rawBody}`; signature header is space separated `v1,<base64 hmac-sha256>` entries.
 * Verified: Polar docs (webhook-id / webhook-timestamp / webhook-signature, 5 minute tolerance, two key schemes).
 * Resend uses Svix with svix-id / svix-timestamp / svix-signature and the same algorithm (verify against resend.com/docs/webhooks).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export type SignatureFailure =
  'missing_headers' | 'bad_timestamp' | 'stale_timestamp' | 'bad_signature';

export interface HeaderNames {
  id: string;
  timestamp: string;
  signature: string;
}
export const STANDARD_HEADERS: HeaderNames = {
  id: 'webhook-id',
  timestamp: 'webhook-timestamp',
  signature: 'webhook-signature',
};
export const SVIX_HEADERS: HeaderNames = {
  id: 'svix-id',
  timestamp: 'svix-timestamp',
  signature: 'svix-signature',
};

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Candidate HMAC keys for a `whsec_` secret. Standard Webhooks libraries base64-decode the part after the prefix.
 * Polar endpoints created before 2026-09-08 instead use the UTF-8 bytes of the whole string (Polar delivery docs).
 */
export function candidateKeys(secret: string, legacyPolarScheme: boolean): Buffer[] {
  const keys: Buffer[] = [];
  const body = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  keys.push(Buffer.from(body, 'base64'));
  if (legacyPolarScheme) keys.push(Buffer.from(secret, 'utf8'));
  return keys;
}

export function signStandardWebhook(
  key: Buffer,
  id: string,
  timestampSec: number,
  rawBody: string,
): string {
  return (
    'v1,' + createHmac('sha256', key).update(`${id}.${timestampSec}.${rawBody}`).digest('base64')
  );
}

export type VerifyResult = { ok: true; id: string } | { ok: false; reason: SignatureFailure };

export function verifySignedWebhook(opts: {
  rawBody: string;
  headers: HeaderReader;
  names: HeaderNames;
  secrets: string[];
  legacyPolarScheme?: boolean;
  now: Date;
  toleranceSec?: number;
}): VerifyResult {
  const id = opts.headers.get(opts.names.id);
  const ts = opts.headers.get(opts.names.timestamp);
  const sig = opts.headers.get(opts.names.signature);
  if (!id || !ts || !sig || opts.secrets.length === 0)
    return { ok: false, reason: 'missing_headers' };
  if (!/^\d{1,12}$/.test(ts)) return { ok: false, reason: 'bad_timestamp' };
  const tolerance = opts.toleranceSec ?? 300;
  if (Math.abs(opts.now.getTime() / 1000 - Number(ts)) > tolerance) {
    return { ok: false, reason: 'stale_timestamp' };
  }
  const provided = sig
    .split(' ')
    .map((p) => p.trim())
    .filter((p) => p.startsWith('v1,'))
    .map((p) => Buffer.from(p.slice(3), 'base64'));
  const signed = `${id}.${ts}.${opts.rawBody}`;
  for (const secret of opts.secrets) {
    for (const key of candidateKeys(secret, opts.legacyPolarScheme ?? false)) {
      const expected = createHmac('sha256', key).update(signed).digest();
      if (provided.some((p) => p.length === expected.length && timingSafeEqual(p, expected))) {
        return { ok: true, id };
      }
    }
  }
  return { ok: false, reason: 'bad_signature' };
}
