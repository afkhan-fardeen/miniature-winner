import { isIP } from 'node:net';

export type TargetRejectReason =
  'invalid_url' | 'bad_scheme' | 'bad_port' | 'userinfo' | 'ip_literal' | 'invalid_host';

export type TargetResult =
  { ok: true; url: URL; host: string } | { ok: false; reason: TargetRejectReason };

const FORBIDDEN_CHARS = /[\u0000- \u007f-\u009f\\]/;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const INTERNAL_SUFFIXES = [
  'localhost',
  'local',
  'localdomain',
  'internal',
  'intranet',
  'lan',
  'home.arpa',
  'corp',
];

/** Lowercase, trailing dot removed. URL already gives punycode; this is idempotent. */
export function normaliseHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, '');
}

function isPlausibleDnsName(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  const labels = host.split('.');
  if (labels.length < 2) return false; // single-label hosts (localhost, metadata) never legitimate
  if (!labels.every((l) => LABEL.test(l))) return false;
  const tld = labels[labels.length - 1]!;
  if (/^\d+$/.test(tld) || /^0x[0-9a-f]*$/i.test(tld)) return false; // WHATWG numeric-TLD IPv4 forms
  return !INTERNAL_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

/**
 * Validates a URL as an allowed outbound target (steps 1-2 of the SSRF algorithm).
 * Rejects: unparseable input, control chars/whitespace/backslash (parser differentials),
 * non-http(s), non-default ports, userinfo, IP literals in any encoding, internal-looking hosts.
 */
export function validateTargetUrl(input: string, base?: string | URL): TargetResult {
  if (typeof input !== 'string' || input.length === 0 || input.length > 4096) {
    return { ok: false, reason: 'invalid_url' };
  }
  // WHATWG silently strips tab/CR/LF and treats "\" as "/"; refuse those instead of normalising.
  if (FORBIDDEN_CHARS.test(input)) return { ok: false, reason: 'invalid_url' };
  let url: URL;
  try {
    url = base ? new URL(input, base) : new URL(input);
  } catch {
    return { ok: false, reason: 'invalid_url' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: 'bad_scheme' };
  }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'userinfo' };
  // url.port is '' for default ports (80 for http, 443 for https).
  if (url.port !== '') return { ok: false, reason: 'bad_port' };
  const host = normaliseHostname(url.hostname);
  if (host.startsWith('[') || isIP(host) !== 0) return { ok: false, reason: 'ip_literal' };
  if (!isPlausibleDnsName(host)) {
    const numericish = host.split('.').every((l) => /^(0x[0-9a-f]*|\d+)$/i.test(l));
    return { ok: false, reason: numericish ? 'ip_literal' : 'invalid_host' };
  }
  url.hash = '';
  url.hostname = host; // drop trailing dot so Host/SNI match the validated name
  return { ok: true, url, host };
}

/**
 * Normalises a user-typed site domain ("Shop.Example.com.", "https://shop.example.com/x")
 * to a bare lowercase punycode hostname, or rejects it.
 */
export function normaliseSiteHost(
  input: string,
): { ok: true; host: string } | { ok: false; reason: TargetRejectReason } {
  const trimmed = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const r = validateTargetUrl(withScheme);
  return r.ok ? { ok: true, host: r.host } : r;
}

/** Suffix match against an abuse deny-list (entries are bare hostnames; subdomains match). */
export function isDenyListedHost(host: string, denyList: Iterable<string>): boolean {
  const h = normaliseHostname(host);
  for (const entry of denyList) {
    const e = normaliseHostname(entry);
    if (h === e || h.endsWith(`.${e}`)) return true;
  }
  return false;
}
