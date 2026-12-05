import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import type { FetchResult } from '@/lib/fetcher/types';
import { dohResolveTxt, DOH_ENDPOINTS, type DohFetch } from '@/lib/fetcher/doh';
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
 * `missing` when at least one resolver answered definitively (records without a match, or NXDOMAIN/NODATA)
 * and none matched; if every resolver failed (SERVFAIL, timeout, refusal) the result is `inconclusive`.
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
  // One healthy resolver that answers definitively (records without a match, NXDOMAIN or NODATA) is
  // enough for `missing`: the others may simply be unreachable from a serverless runtime.
  if (definite > 0) return { outcome: 'missing', detail: 'txt_absent' };
  return { outcome: 'inconclusive', detail: 'dns_unavailable' };
}

/**
 * Default TXT resolvers: two public UDP servers plus two DNS-over-HTTPS endpoints (UDP DNS is often
 * blocked or slow on serverless runtimes). Override via config in the app.
 */
export function createTxtResolvers(
  servers: string[][] = [['1.1.1.1'], ['8.8.8.8']],
  opts: { doh?: boolean; dohFetch?: DohFetch } = {},
): TxtResolver[] {
  const udp = servers.map((s) => {
    const r = new Resolver({ timeout: 4000, tries: 2 });
    r.setServers(s);
    return (name: string) => r.resolveTxt(name);
  });
  const doh =
    opts.doh === false
      ? []
      : DOH_ENDPOINTS.map((e) => (name: string) => dohResolveTxt(e, name, opts.dohFetch));
  return [...udp, ...doh];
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

/** The apex and its `www.` counterpart: Shopify storefronts redirect between the two. */
export function siteHostPair(host: string): [string, string] {
  const h = normaliseHostname(host);
  return h.startsWith('www.') ? [h, h.slice(4)] : [h, `www.${h}`];
}

const REASON_RANK = ['locked', 'redirect_external', 'blocked', 'timeout'];
const rank = (d?: string) => {
  const i = REASON_RANK.indexOf(d ?? '');
  return i === -1 ? REASON_RANK.length : i;
};

async function checkMetaOnce(
  url: string,
  hosts: string[],
  token: string,
  fetchHomepage: HomepageFetcher,
): Promise<CheckResult & { final?: string }> {
  const r = await fetchHomepage(url, hosts);
  let redirectedTo: string | undefined;
  if (r.ok && r.outcome === 'redirect_external' && r.destination) {
    // The entered host (e.g. a myshopify.com handle) redirects to the store's own domain. Follow it
    // once, SSRF-guarded as usual with only that host allowed; it only counts if the exact token tag
    // is on the final page, which only the store's owner can place.
    try {
      const d = new URL(r.destination);
      if (d.protocol === 'https:') {
        const dest = normaliseHostname(d.hostname);
        const r2 = await fetchHomepage(d.toString(), [dest]);
        if (r2.ok && r2.outcome !== 'redirect_external') {
          if (extractVerificationMetas(r2.body).some((c) => tokensEqual(c, token))) {
            return { outcome: 'verified', detail: `redirected_to=${dest}` };
          }
          redirectedTo = dest;
        }
      }
    } catch {
      /* fall through to the original redirect_external result */
    }
  }
  if (redirectedTo) return { outcome: 'inconclusive', detail: 'redirect_external' };
  if (!r.ok) return { outcome: 'inconclusive', detail: r.reason };
  if (extractVerificationMetas(r.body).some((c) => tokensEqual(c, token))) {
    return { outcome: 'verified' };
  }
  let final: string | undefined;
  try {
    final = new URL(r.url).hostname;
  } catch {
    final = undefined;
  }
  if (r.outcome === 'ok' && r.status === 200)
    return { outcome: 'missing', detail: 'meta_absent', final };
  return {
    outcome: 'inconclusive',
    detail: r.outcome === 'ok' ? `status_${r.status}` : r.outcome,
  };
}

/**
 * Fetches the homepage through the injected SSRF-safe fetcher with the verified host set limited
 * to the apex and its `www.` counterpart (so redirects between the two are followed, nothing else),
 * and requires an exact `content` match on the final same-site page. When the first URL is
 * inconclusive the counterpart is tried too. Details: meta_absent, locked, redirect_external,
 * blocked, status_NNN or a fetch error reason (timeout, dns_failed, ...).
 */
export async function checkMetaTag(args: {
  host: string;
  token: string;
  fetchHomepage: HomepageFetcher;
}): Promise<CheckResult> {
  const pair = siteHostPair(args.host);
  const hosts = [...pair];
  const first = await checkMetaOnce(`https://${pair[0]}/`, hosts, args.token, args.fetchHomepage);
  if (first.outcome === 'verified' || first.outcome === 'missing') {
    return { outcome: first.outcome, detail: first.detail };
  }
  const second = await checkMetaOnce(`https://${pair[1]}/`, hosts, args.token, args.fetchHomepage);
  if (second.outcome === 'verified') return { outcome: 'verified' };
  if (second.outcome === 'missing') return { outcome: 'missing', detail: second.detail };
  const best = rank(second.detail) < rank(first.detail) ? second : first;
  return { outcome: 'inconclusive', detail: best.detail };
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
  /** Machine-readable reason when not verified (the last method's detail, or token_expired). */
  reason?: string;
}> {
  if (isTokenExpired(args.tokenCreatedAt, args.now)) {
    return { outcome: 'inconclusive', results: {}, reason: 'token_expired' };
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
  const reason = Object.values(results)
    .map((r) => r.detail)
    .filter(Boolean)
    .pop();
  return { outcome, results, reason };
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
