/**
 * PII, page-body and secret scrubbing for Sentry events. Pure functions (no Sentry import) so they are unit tested
 * and shared by the client, server and edge configs. Principle: send stack traces and tags, never content.
 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SECRETS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk|pk|rk|re|whsec|polar_[a-z]+)_[A-Za-z0-9_]{8,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, // JWT
  /\bpostgres(?:ql)?:\/\/[^\s'"]+/gi,
  /\bklyroo-verify=[A-Za-z0-9-]{16,}/g,
  /\b[0-9a-f]{64}\b/gi, // invite and verification tokens
];
const SENSITIVE_KEY =
  /^(authorization|cookie|set-cookie|x-api-key|password|token|secret|body|html|content|email|apikey|api_key|access_token|refresh_token|dsn)$/i;
const MAX_STRING = 500;

export function scrubString(s: string): string {
  let out = s.replace(EMAIL, '[email]');
  for (const r of SECRETS) out = out.replace(r, '[redacted]');
  return out.length > MAX_STRING ? `${out.slice(0, MAX_STRING)}…` : out;
}

export function scrubValue(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return scrubString(v);
  if (v === null || typeof v !== 'object') return v;
  if (depth > 6) return '[truncated]';
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => scrubValue(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : scrubValue(val, depth + 1);
  }
  return out;
}

/** Removes the query string and fragment: they can carry tokens (`/invite?token=`, auth codes). */
export function scrubUrl(u: string): string {
  try {
    const url = new URL(u, 'http://x');
    const base = `${url.pathname}`;
    return /^[a-z]+:\/\//i.test(u) ? `${url.origin}${base}` : base;
  } catch {
    return scrubString(u.split('?')[0] ?? '');
  }
}

type AnyEvent = {
  request?: {
    url?: string;
    headers?: unknown;
    cookies?: unknown;
    data?: unknown;
    query_string?: unknown;
  };
  user?: Record<string, unknown>;
  extra?: unknown;
  contexts?: unknown;
  breadcrumbs?: { message?: string; data?: unknown; category?: string }[];
  message?: string;
  exception?: { values?: { value?: string }[] };
  tags?: Record<string, unknown>;
  server_name?: string;
};

/** Sentry `beforeSend` / `beforeSendTransaction`. Always returns the event (scrubbed), never drops errors. */
export function scrubEvent<T extends object>(input: T): T {
  const event = input as AnyEvent;
  if (event.request) {
    if (event.request.url) event.request.url = scrubUrl(event.request.url);
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
  }
  if (event.user) event.user = event.user.id ? { id: String(event.user.id) } : {};
  if (event.extra) event.extra = scrubValue(event.extra) as never;
  if (event.contexts) event.contexts = scrubValue(event.contexts) as never;
  if (event.message) event.message = scrubString(event.message);
  for (const v of event.exception?.values ?? []) if (v.value) v.value = scrubString(v.value);
  event.breadcrumbs = (event.breadcrumbs ?? []).map((b) => ({
    ...b,
    ...(b.message ? { message: scrubString(b.message) } : {}),
    ...(b.data ? { data: scrubValue(b.data) } : {}),
  }));
  delete event.server_name;
  return input;
}
