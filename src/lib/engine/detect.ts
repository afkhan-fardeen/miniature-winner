/**
 * Pure change detectors: a fetch result (plus stored state) in, a CheckRun out. No I/O.
 * Blocked, locked and inconclusive responses never produce findings (04-engine.md rule).
 */
import type { FetchFailure, FetchResult, FetchSuccess } from '@/lib/fetcher/types';
import { ENGINE } from './config';
import { normaliseText } from './seo';
import { subjectPath } from './fingerprint';
import type { CheckRun, Finding, RunKind } from './types';

const TARGET_ERRORS = new Set([
  'timeout',
  'connect_error',
  'tls_error',
  'dns_failed',
  'dns_no_records',
]);

/** Thrown for failures that are ours (SSRF block, bad URL, deferral), not the storefront's: retried via the queue. */
export class InfraError extends Error {
  constructor(
    message: string,
    readonly retryAt?: number,
  ) {
    super(message);
  }
}

const nonContent = (r: FetchSuccess): RunKind | null =>
  r.outcome === 'blocked'
    ? 'blocked'
    : r.outcome === 'locked'
      ? 'locked'
      : r.outcome === 'inconclusive'
        ? 'inconclusive'
        : null;

function base(r: FetchResult, ms?: number): Pick<CheckRun, 'finalUrl' | 'responseMs' | 'chain'> {
  return {
    finalUrl: r.url,
    responseMs: ms ?? null,
    chain: r.hops.map((h) => ({ url: h.url, status: h.status ?? null })),
  };
}

function targetFailureOrThrow(r: FetchFailure): { reason: string } {
  if (r.reason === 'deferred') throw new InfraError('fetch_deferred', r.retryAt);
  if (
    TARGET_ERRORS.has(r.reason) ||
    r.reason === 'body_too_large' ||
    r.reason === 'redirect_loop' ||
    r.reason === 'too_many_redirects' ||
    r.reason === 'redirect_invalid'
  )
    return { reason: r.reason };
  throw new InfraError(`fetch_${r.reason}`);
}

const SOFT_404 = /404|page not found/i;
const CHALLENGE_BODY = /just a moment|\/cdn-cgi\/challenge-platform|checking your browser/i;

/** A bot wall served with 200 (the fetcher only treats 403 + markers as blocked). Never a content change. */
export function looksLikeChallenge(r: FetchSuccess): boolean {
  return r.status >= 200 && r.status < 300 && CHALLENGE_BODY.test(r.body.slice(0, 4096));
}

export function titleOf(body: string): string | null {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(body);
  return m ? normaliseText(m[1]!) : null;
}

/** URL check: final status of a GET (URL-01..URL-06). */
export function classifyUrl(r: FetchResult, path: string, ms?: number): CheckRun {
  const b = base(r, ms);
  if (!r.ok) {
    const { reason } = targetFailureOrThrow(r);
    const f = (code: Finding['code'], transient: boolean): Finding => ({
      code,
      subject: path,
      transient,
      detail: { reason },
    });
    if (reason === 'redirect_loop')
      return { kind: 'fail', findings: [f('URL.LOOP', false)], errorCode: reason, ...b };
    if (reason === 'too_many_redirects' || reason === 'redirect_invalid')
      return { kind: 'fail', findings: [f('URL.CHAIN', false)], errorCode: reason, ...b };
    if (reason === 'body_too_large') return { kind: 'pass', findings: [], errorCode: null, ...b };
    return { kind: 'fail', findings: [f('URL.TIMEOUT', true)], errorCode: reason, ...b };
  }
  const nc = nonContent(r);
  if (nc)
    return {
      kind: nc,
      findings: [],
      httpStatus: r.status,
      retryAfterMs: r.retryAfterMs,
      errorCode: nc,
      ...b,
    };
  const mk = (code: Finding['code'], transient: boolean): CheckRun => ({
    kind: 'fail',
    findings: [{ code, subject: path, transient, detail: { status: r.status } }],
    httpStatus: r.status,
    errorCode: String(r.status),
    ...b,
  });
  if (r.outcome === 'redirect_external')
    return { kind: 'pass', findings: [], httpStatus: r.status, ...b };
  if (looksLikeChallenge(r))
    return { kind: 'blocked', findings: [], httpStatus: r.status, errorCode: 'blocked', ...b };
  if (r.status === 404 || r.status === 410) return mk('URL.404', false);
  if (r.status >= 500) return mk('URL.5XX', true);
  if (r.status === 200) {
    const t = titleOf(r.body);
    if (t && SOFT_404.test(t)) return mk('URL.SOFT_404', false);
  }
  return { kind: 'pass', findings: [], httpStatus: r.status, ...b };
}

export interface ImageProbe {
  ok: boolean;
  status?: number;
  reason?: 'status' | 'not_image' | 'empty' | 'timeout' | 'network';
  transient?: boolean;
  blocked?: boolean;
}

/** HEAD result needing the ranged GET fallback: 403, 405, 501 or no Content-Type (IMG-03). */
export function needsRangeFallback(r: FetchResult): boolean {
  if (!r.ok) return false;
  if (r.status === 403 || r.status === 405 || r.status === 501) return true;
  return r.status >= 200 && r.status < 300 && !r.headers['content-type'];
}

/** Classify one image response (HEAD or ranged GET). 2xx/206, image/*, length over 100 bytes when known. */
export function classifyImage(r: FetchResult): ImageProbe {
  if (!r.ok) {
    if (r.reason === 'deferred') throw new InfraError('fetch_deferred', r.retryAt);
    if (r.reason === 'timeout') return { ok: false, reason: 'timeout', transient: true };
    if (TARGET_ERRORS.has(r.reason)) return { ok: false, reason: 'network', transient: true };
    throw new InfraError(`fetch_${r.reason}`);
  }
  const nc = nonContent(r);
  if (nc === 'blocked' || nc === 'locked') return { ok: true, blocked: true, status: r.status };
  if (r.status >= 500) return { ok: false, status: r.status, reason: 'status', transient: true };
  if (r.status === 429) return { ok: true, blocked: true, status: r.status };
  if (r.status < 200 || r.status >= 300)
    return { ok: false, status: r.status, reason: 'status', transient: false };
  const ct = (r.headers['content-type'] ?? '').toLowerCase();
  if (!ct.startsWith('image/'))
    return { ok: false, status: r.status, reason: 'not_image', transient: false };
  const len = knownLength(r.headers);
  if (len !== undefined && len <= 100)
    return { ok: false, status: r.status, reason: 'empty', transient: false };
  return { ok: true, status: r.status };
}

function knownLength(h: Record<string, string>): number | undefined {
  const cr = /\/(\d+)\s*$/.exec(h['content-range'] ?? '');
  if (cr) return Number(cr[1]);
  if (h['content-length'] !== undefined && /^\d+$/.test(h['content-length']))
    return Number(h['content-length']);
  return undefined;
}

export interface ImageInput {
  src: string;
  position: number;
}

/** Build findings for a product's images from probes (IMG-01, IMG-02, IMG-04, IMG-08). */
export function imageFindings(
  path: string,
  images: ImageInput[],
  probes: Map<string, ImageProbe>,
  opts: { listKnown: boolean },
): CheckRun {
  const findings: Finding[] = [];
  if (images.length === 0) {
    if (opts.listKnown)
      findings.push({
        code: 'IMG.NONE',
        subject: path,
        transient: false,
        detail: { subtype: 'missing_in_record' },
      });
    return { kind: findings.length ? 'fail' : 'pass', findings };
  }
  let anyBlocked = false;
  const sorted = [...images]
    .sort((a, b) => a.position - b.position)
    .slice(0, ENGINE.IMAGES_PER_PRODUCT);
  const primary = sorted[0]!.position;
  for (const img of sorted) {
    const p = probes.get(img.src);
    if (!p) continue;
    if (p.blocked) {
      anyBlocked = true;
      continue;
    }
    if (p.ok) continue;
    findings.push({
      code: 'IMG.MISSING',
      subject: `${path}#${subjectPath(img.src)}`,
      transient: p.transient === true,
      flags: { primaryImage: img.position === primary },
      detail: {
        subtype: 'url_fails',
        reason: p.reason ?? 'status',
        status: p.status ?? null,
        src: img.src,
      },
    });
  }
  if (findings.length === 0 && anyBlocked) return { kind: 'blocked', findings: [] };
  return { kind: findings.length ? 'fail' : 'pass', findings };
}

// ---------------------------------------------------------------------------------------------- redirects

export interface RedirectContext {
  path: string;
  siteHosts: Iterable<string>;
  /** Normalised baseline destination from the last accepted redirect snapshot; undefined = no baseline yet. */
  baseline?: string | null | undefined;
  ignoreLocale?: boolean;
  chainWarnHops?: number;
}

const stripWww = (h: string) => h.toLowerCase().replace(/^www\./, '');
const LOCALE = /^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i;

/** Destination as a comparable string: on-domain -> path+query (locale prefix optional), off-domain -> full URL. */
export function normaliseDestination(
  url: string,
  siteHosts: Iterable<string>,
  ignoreLocale = true,
): string {
  const hosts = new Set([...siteHosts].map(stripWww));
  try {
    const u = new URL(url);
    if (!hosts.has(stripWww(u.hostname)))
      return `${u.protocol}//${u.hostname.toLowerCase()}${u.pathname}${u.search}`;
    let p = u.pathname || '/';
    if (ignoreLocale) p = p.replace(LOCALE, '') || '/';
    return p + u.search;
  } catch {
    return url;
  }
}

/** Number of redirects that matter: scheme-only and www-only hops (baseline canonicalisation, RDR-08) are not counted. */
export function meaningfulHops(hops: { url: string }[]): number {
  let n = 0;
  for (let i = 0; i + 1 < hops.length; i++) {
    const a = hops[i]!.url.replace(/^https?:\/\/(www\.)?/i, '');
    const b = hops[i + 1]!.url.replace(/^https?:\/\/(www\.)?/i, '');
    if (a !== b) n++;
  }
  return n;
}

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );
export function jaccard(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (x.size === 0 && y.size === 0) return 1;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter);
}

/** Advisory: old product landing on home, /collections/all, another collection, or a dissimilar handle. */
export function isIrrelevantDestination(sourcePath: string, dest: string): boolean {
  if (!sourcePath.startsWith('/products/')) return false;
  const d = dest.split('?')[0]!;
  if (d === '/' || d === '/collections/all' || /^\/collections\/[^/]+$/.test(d)) return true;
  const dm = /^\/products\/([^/]+)/.exec(d);
  if (!dm) return false;
  return jaccard(sourcePath.slice('/products/'.length), dm[1]!) < 0.3;
}

/** Redirect check (RDR-01..RDR-09). The caller writes the baseline snapshot when `observed.destination` is new. */
export function classifyRedirect(r: FetchResult, ctx: RedirectContext, ms?: number): CheckRun {
  const b = base(r, ms);
  const hosts = [...ctx.siteHosts];
  const warn = ctx.chainWarnHops ?? ENGINE.RDR_CHAIN_WARN_HOPS;
  const f = (
    code: Finding['code'],
    transient = false,
    detail: Finding['detail'] = {},
  ): Finding => ({
    code,
    subject: ctx.path,
    transient,
    detail,
  });
  if (!r.ok) {
    const { reason } = targetFailureOrThrow(r);
    if (reason === 'redirect_loop')
      return {
        kind: 'fail',
        findings: [f('RDR.LOOP', false, { reason })],
        errorCode: reason,
        ...b,
      };
    if (reason === 'too_many_redirects')
      return {
        kind: 'fail',
        findings: [f('RDR.CHAIN', false, { reason, hops: r.hops.length })],
        errorCode: reason,
        ...b,
      };
    return {
      kind: 'fail',
      findings: [f('RDR.DEST_404', true, { reason })],
      errorCode: reason,
      ...b,
    };
  }
  const nc = nonContent(r);
  if (nc)
    return {
      kind: nc,
      findings: [],
      httpStatus: r.status,
      retryAfterMs: r.retryAfterMs,
      errorCode: nc,
      ...b,
    };

  const hops = meaningfulHops(r.hops);
  const external = r.outcome === 'redirect_external';
  const destUrl = external ? (r.destination ?? r.url) : r.url;
  const redirected = external || hops > 0;
  const destination = redirected
    ? normaliseDestination(destUrl, hosts, ctx.ignoreLocale ?? true)
    : null;
  const findings: Finding[] = [];

  if (!external && r.status >= 400) {
    findings.push(f('RDR.DEST_404', r.status >= 500, { status: r.status, destination }));
  }
  if (hops > warn) findings.push(f('RDR.CHAIN', false, { hops }));
  if (ctx.baseline !== undefined && destination !== ctx.baseline) {
    findings.push(
      f('RDR.DEST_CHANGED', false, { before: ctx.baseline, after: destination, external }),
    );
  } else if (external && ctx.baseline === undefined) {
    findings.push(f('RDR.DEST_CHANGED', false, { before: null, after: destination, external }));
  }
  if (destination && isIrrelevantDestination(ctx.path, destination)) {
    findings.push(f('RDR.IRRELEVANT', false, { destination }));
  }
  return {
    kind: findings.length ? 'fail' : 'pass',
    findings,
    httpStatus: r.status,
    observed: { destination, hops, external },
    ...b,
  };
}
