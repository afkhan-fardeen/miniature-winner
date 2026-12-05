/**
 * Content Security Policy (05-security.md). The app uses a per-request nonce set in src/proxy.ts;
 * the static marketing site uses a header-only policy from next.config.ts (no nonce is possible
 * on prerendered pages, so inline bootstrap scripts need 'unsafe-inline' there).
 */
import { DEFAULT_APP_URL } from '../../config/brand';

export interface CspOptions {
  nonce?: string;
  dev?: boolean;
  supabaseUrl?: string;
  /** Sentry DSN; its ingest origin is added to connect-src (regional hosts differ from *.ingest.sentry.io). */
  sentryDsn?: string;
}

function supabaseSources(url?: string): string[] {
  if (!url) return [];
  try {
    const u = new URL(url);
    return [`https://${u.host}`, `wss://${u.host}`];
  } catch {
    return [];
  }
}

/**
 * Astryx injects one runtime <style> (the @position-try rules) without a nonce. It is allowed by hash instead of
 * 'unsafe-inline'. Re-generate when upgrading Astryx: the Playwright CSP test fails with the new hash in the message.
 */
export const ASTRYX_STYLE_HASHES = ["'sha256-7RCzpugkJ4JcWivB/25TI7s8Lxo575bXK3fGWOd+B9E='"];

function sentrySource(dsn?: string): string[] {
  if (!dsn) return [];
  try {
    return [`https://${new URL(dsn).host.replace(/^[^.]+@/, '')}`];
  } catch {
    return [];
  }
}

export function buildAppCsp({ nonce, dev = false, supabaseUrl, sentryDsn }: CspOptions): string {
  const connect = [
    "'self'",
    ...supabaseSources(supabaseUrl),
    'https://*.ingest.sentry.io',
    ...sentrySource(sentryDsn),
  ];
  const script = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(dev ? ["'unsafe-eval'"] : []),
  ];
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    // Astryx ships static CSS; inline style attributes (not style elements) are allowed narrowly.
    `style-src 'self' 'nonce-${nonce}' ${ASTRYX_STYLE_HASHES.join(' ')}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function buildMarketingCsp({
  dev = false,
  appUrl = DEFAULT_APP_URL,
}: { dev?: boolean; appUrl?: string } = {}): string {
  const appOrigin = (() => {
    try {
      return new URL(appUrl).origin;
    } catch {
      return new URL(DEFAULT_APP_URL).origin;
    }
  })();
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${appOrigin}`,
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function cspHeaderName(env: Record<string, string | undefined> = process.env): string {
  return env.CSP_REPORT_ONLY === '1'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';
}

export const COMMON_SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
];
