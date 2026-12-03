import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import type { FetchResult } from '@/lib/fetcher/types';
import { normaliseHostname } from './url';

export const TOKEN_TTL_MS = 14 * 24 * 3600 * 1000;
export const LAPSE_STRIKES = 3;
export const LAPSING_GRACE_MS = 7 * 24 * 3600 * 1000;

export type CheckOutcome = 'verified' | 'missing' | 'inconclusive';
export type VerifyMethod = 'dns' | 'meta';
export interface CheckResult {
  outcome: CheckOutcome;
  detail?: string;
}

/** 32 random bytes, base64url (43 chars, 256 bits). `rng` is injectable for tests. */
export function generateVerificationToken(rng: (n: number) => Uint8Array = randomBytes): string {
  return Buffer.from(rng(32)).toString('base64url');
}

export function isTokenExpired(createdAt: Date | number, now: Date | number = Date.now()): boolean {
  return Number(now) - Number(createdAt) >= TOKEN_TTL_MS;
}

/** Constant-time string comparison. */
export function tokensEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const dnsRecordName = (host: string) => `_klyroo.${normaliseHostname(host)}`;
export const dnsRecordValue = (token: string) => `klyroo-verify=${token}`;
export const metaTagSnippet = (token: string) =>
  `<meta name="klyroo-site-verification" content="${token}">`;

// ---- DNS TXT -----------------------------------------------------------------------------

/** Returns TXT records as chunk arrays (as node:dns does). Rejects with an error carrying `code`. */
export type TxtResolver = (name: string) => Promise<string[][]>;

const DEFINITE_MISS = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN']);

/**
 * Passes if any resolver returns a TXT record exactly equal to `klyroo-verify=<token>`.
 * `missing` only when every resolver answered definitively (records without a match, or NXDOMAIN/NODATA);
 * SERVFAIL, timeouts and refusals make the result `inconclusive` (no strike).
 */
export async function checkDnsTxt(args: {
  host: string;
  token: string;
  resolvers: TxtResolver[];
}): Promise<CheckResult> {
  const name = dnsRecordName(args.host);
  const expected = dnsRecordValue(args.token);
  const settled = await Promise.allSettled(args.resolvers.map((r) => r(name)));
  let definite = 0;
  for (const s of settled) {
    if (s.status === 'fulfilled') {
      if (s.value.some((chunks) => tokensEqual(chunks.join(''), expected))) {
        return { outcome: 'verified' };
      }
      definite++;
    } else if (DEFINITE_MISS.has((s.reason as { code?: string })?.code ?? '')) {
      definite++;
    }
  }
  if (settled.length > 0 && definite === settled.length)
    return { outcome: 'missing', detail: 'txt_absent' };
  return { outcome: 'inconclusive', detail: 'dns_unavailable' };
}

/** Default TXT resolvers on two public servers (override via env/config in the app). */
export function createTxtResolvers(
  servers: string[][] = [['1.1.1.1'], ['8.8.8.8']],
): TxtResolver[] {
  return servers.map((s) => {
    const r = new Resolver({ timeout: 3000, tries: 1 });
    r.setServers(s);
    return (name: string) => r.resolveTxt(name);
  });
}

// ---- Meta tag ----------------------------------------------------------------------------

function parseAttrs(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = tag.replace(/^<meta/i, '').replace(/\/?>$/, '');
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const k = m[1]!.toLowerCase();
    if (!attrs.has(k)) attrs.set(k, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Extracts every `klyroo-site-verification` meta content value from the document head. */
export function extractVerificationMetas(html: string): string[] {
  const noComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const headEnd = noComments.search(/<\/head\s*>/i);
  const scope = (headEnd === -1 ? noComments : noComments.slice(0, headEnd)).replace(
    /<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi,
    '',
  );
  const out: string[] = [];
  for (const tag of scope.match(/<meta\b[^>]*>/gi) ?? []) {
    const a = parseAttrs(tag);
    if ((a.get('name') ?? '').trim().toLowerCase() === 'klyroo-site-verification') {
      out.push(a.get('content') ?? '');
    }
  }
  return out;
}

export type HomepageFetcher = (url: string, verifiedHosts: string[]) => Promise<FetchResult>;

/**
 * Fetches the homepage through the injected SSRF-safe fetcher with the verified host set limited
 * to this one host (so only same-host redirects are followed) and requires an exact `content` match.
 */
export async function checkMetaTag(args: {
  host: string;
  token: string;
  fetchHomepage: HomepageFetcher;
}): Promise<CheckResult> {
  const host = normaliseHostname(args.host);
  const r = await args.fetchHomepage(`https://${host}/`, [host]);
  if (!r.ok) return { outcome: 'inconclusive', detail: r.reason };
  if (extractVerificationMetas(r.body).some((c) => tokensEqual(c, args.token))) {
    return { outcome: 'verified' };
  }
  if (r.outcome === 'ok' && r.status === 200) return { outcome: 'missing', detail: 'meta_absent' };
  return { outcome: 'inconclusive', detail: r.outcome === 'ok' ? `status_${r.status}` : r.outcome };
}

// ---- Orchestration and lifecycle ------------------------------------------------------------

export interface VerifyDeps {
  txtResolvers: TxtResolver[];
  fetchHomepage: HomepageFetcher;
}

/** Tries each method (DNS first). Verified on the first pass; otherwise `missing` only if all answered missing. */
export async function runVerification(args: {
  host: string;
  token: string;
  tokenCreatedAt: Date | number;
  methods?: VerifyMethod[];
  deps: VerifyDeps;
  now?: Date | number;
}): Promise<{
  outcome: CheckOutcome;
  method?: VerifyMethod;
  results: Partial<Record<VerifyMethod, CheckResult>>;
}> {
  if (isTokenExpired(args.tokenCreatedAt, args.now)) {
    return { outcome: 'inconclusive', results: {} };
  }
  const results: Partial<Record<VerifyMethod, CheckResult>> = {};
  for (const m of args.methods ?? ['dns', 'meta']) {
    const r =
      m === 'dns'
        ? await checkDnsTxt({
            host: args.host,
            token: args.token,
            resolvers: args.deps.txtResolvers,
          })
        : await checkMetaTag({
            host: args.host,
            token: args.token,
            fetchHomepage: args.deps.fetchHomepage,
          });
    results[m] = r;
    if (r.outcome === 'verified') return { outcome: 'verified', method: m, results };
  }
  const all = Object.values(results);
  const outcome =
    all.length > 0 && all.every((r) => r.outcome === 'missing') ? 'missing' : 'inconclusive';
  return { outcome, results };
}

export type SiteVerificationState = 'verified' | 'lapsing' | 'lapsed';
export interface VerificationLifecycle {
  state: SiteVerificationState;
  strikes: number;
  lapsingSince: number | null;
}

/**
 * Weekly re-verification transitions: pass resets (and restores from lapsing/lapsed);
 * inconclusive changes nothing; a definite miss adds a strike. 3 strikes -> lapsing;
 * 7 days in lapsing without a pass -> lapsed.
 */
export function applyReverification(
  s: VerificationLifecycle,
  result: CheckOutcome,
  now: number = Date.now(),
): VerificationLifecycle {
  if (result === 'verified') return { state: 'verified', strikes: 0, lapsingSince: null };
  let next = s;
  if (result === 'missing') {
    const strikes = s.strikes + 1;
    next =
      s.state === 'verified' && strikes >= LAPSE_STRIKES
        ? { state: 'lapsing', strikes, lapsingSince: now }
        : { ...s, strikes };
  }
  if (
    next.state === 'lapsing' &&
    next.lapsingSince !== null &&
    now - next.lapsingSince >= LAPSING_GRACE_MS
  ) {
    return { ...next, state: 'lapsed' };
  }
  return next;
}
