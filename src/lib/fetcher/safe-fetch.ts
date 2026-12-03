import { isBlockedAddress, parseIPv4 } from '@/lib/security/ip';
import { normaliseHostname, validateTargetUrl } from '@/lib/security/url';
import { classifyResponse, parseRetryAfter } from './detect';
import { systemResolver } from './dns';
import { nodeTransport } from './transport';
import {
  SHOPIFY_CDN_HOSTS,
  USER_AGENT,
  type FetchContext,
  type FetchErrorReason,
  type FetchFailure,
  type FetchOptions,
  type FetchResult,
  type Hop,
  type ResolvedAddress,
  type TransportResponse,
} from './types';

const DEFAULTS = {
  maxRedirects: 5,
  maxBodyBytes: 1024 * 1024,
  connectTimeoutMs: 3000,
  headersTimeoutMs: 5000,
  totalTimeoutMs: 10_000,
  dnsTimeoutMs: 2000,
  maxDnsRecords: 8,
} as const;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BLOCKED_REQUEST_HEADERS =
  /^(host|cookie|authorization|user-agent|accept-encoding|proxy-.*|connection|content-length|transfer-encoding)$/i;
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/**
 * The test-host loopback exemption (fakestore) works only when NODE_ENV is "test" and no
 * Vercel environment is set. In every other environment it is ignored (SEC-15).
 */
export function isTestLoopbackAllowed(
  host: string,
  suffix: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!suffix || env.NODE_ENV !== 'test' || env.VERCEL_ENV || env.VERCEL) return false;
  const s = normaliseHostname(suffix);
  return host === s || host.endsWith(`.${s}`);
}

/** Normalised key for loop detection: lowercase host, no fragment, trailing slash kept. */
function loopKey(u: URL): string {
  return `${u.protocol}//${normaliseHostname(u.hostname)}${u.pathname}${u.search}`;
}

function buildHeaders(extra: Record<string, string> | undefined): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
    'Accept-Encoding': 'gzip, br',
    'Accept-Language': 'en',
  };
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (!TOKEN.test(k) || BLOCKED_REQUEST_HEADERS.test(k) || /[\r\n\0]/.test(v)) continue;
    h[k] = v;
  }
  return h;
}

function mapTransportError(err: unknown): { reason: FetchErrorReason; detail: string } {
  const e = err as { code?: string; message?: string; name?: string };
  const code = e?.code ?? e?.name ?? 'error';
  const msg = e?.message ?? '';
  if (msg === 'decompression_ratio_exceeded') return { reason: 'body_too_large', detail: msg };
  if (
    msg === 'connect_timeout' ||
    msg === 'headers_timeout' ||
    e?.name === 'AbortError' ||
    code === 'ETIMEDOUT'
  )
    return { reason: 'timeout', detail: msg || code };
  if (/^(ERR_TLS_|CERT_|DEPTH_ZERO|UNABLE_TO_|SELF_SIGNED|ERR_SSL)/.test(code) || code === 'EPROTO')
    return { reason: 'tls_error', detail: code };
  return { reason: 'connect_error', detail: code };
}

async function resolveOnce(
  host: string,
  resolver: NonNullable<FetchContext['resolver']>,
  timeoutMs: number,
): Promise<ResolvedAddress[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(
      () => rej(Object.assign(new Error('dns_timeout'), { code: 'DNS_TIMEOUT' })),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([resolver(host), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * SSRF-safe fetch. Steps follow 05-security.md: validate URL, host-bind, resolve once,
 * block-list every address, pin the IP, limiter, manual redirects with full re-validation per hop.
 * Never throws; returns a typed failure instead.
 */
export async function safeFetch(
  input: string,
  ctx: FetchContext,
  options: FetchOptions = {},
): Promise<FetchResult> {
  const o = { ...DEFAULTS, ...options };
  const method = options.method ?? 'GET';
  const resolver = ctx.resolver ?? systemResolver;
  const transport = ctx.transport ?? nodeTransport;
  const allowed = new Set<string>();
  for (const h of ctx.verifiedHosts) allowed.add(normaliseHostname(h));
  if (ctx.allowImageHosts) for (const h of SHOPIFY_CDN_HOSTS) allowed.add(h);

  const hops: Hop[] = [];
  const seen = new Set<string>();
  let current = input;
  let base: URL | undefined;
  let prev: { status: number; headers: Record<string, string> } | undefined;

  const fail = (
    reason: FetchErrorReason,
    url: string,
    extra: Partial<FetchFailure> = {},
  ): FetchFailure => {
    ctx.log?.({ reason, host: safeHost(url), hop: hops.length });
    return { ok: false, reason, url, hops, ...extra };
  };

  for (let hop = 0; ; hop++) {
    // 1-2. Parse and validate; relative Location values resolve against the previous URL.
    const t = validateTargetUrl(current, base);
    if (!t.ok) return fail(t.reason, current);
    const { url, host } = t;
    if (url.protocol === 'http:' && options.allowHttp === false) return fail('bad_scheme', current);

    // 3. Host binding. After a redirect, an unverified host is the recorded destination, not fetched.
    if (!allowed.has(host)) {
      if (hop > 0 && prev) {
        ctx.log?.({ reason: 'external_host_skipped', host, hop });
        return {
          ok: true,
          outcome: 'redirect_external',
          status: prev.status,
          url: hops[hops.length - 1]?.url ?? input,
          destination: url.toString(),
          headers: prev.headers,
          body: '',
          bytes: 0,
          hops,
        };
      }
      return fail('host_not_verified', current, { detail: 'external_host_skipped' });
    }

    const key = loopKey(url);
    if (seen.has(key)) return fail('redirect_loop', url.toString());
    seen.add(key);

    // 4-5. Resolve once, validate every address, reject the whole host if any is blocked.
    let addrs: ResolvedAddress[];
    try {
      addrs = await resolveOnce(host, resolver, o.dnsTimeoutMs);
    } catch (e) {
      return fail('dns_failed', url.toString(), {
        detail: (e as { code?: string }).code ?? 'dns_error',
      });
    }
    if (addrs.length === 0) return fail('dns_no_records', url.toString());
    if (addrs.length > o.maxDnsRecords) return fail('dns_too_many_records', url.toString());
    const loopbackOk = isTestLoopbackAllowed(host, ctx.testLoopbackSuffix);
    for (const a of addrs) {
      if (!isBlockedAddress(a.address)) continue;
      const b = parseIPv4(a.address);
      if (loopbackOk && b?.[0] === 127) continue;
      return fail('blocked_address', url.toString());
    }
    const pinned = addrs[0]!;
    hops.push({ url: url.toString(), address: pinned.address });
    const hopRecord = hops[hops.length - 1]!;

    // 7. Per-host limiter; a deferral is not a failure of the target.
    let release: (() => void) | undefined;
    if (ctx.limiter) {
      const d = await ctx.limiter.acquire(host);
      if ('deferUntil' in d) return fail('deferred', url.toString(), { retryAt: d.deferUntil });
      release = d.release;
    }

    // 6, 8, 9. Pinned connection, fixed headers, timeouts, streamed capped body.
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), o.totalTimeoutMs);
    const aborted = new Promise<never>((_, rej) =>
      ac.signal.addEventListener(
        'abort',
        () => rej(Object.assign(new Error('total_timeout'), { name: 'AbortError' })),
        { once: true },
      ),
    );
    aborted.catch(() => undefined);
    let res: TransportResponse | undefined;
    try {
      res = await Promise.race([
        transport({
          url,
          method,
          headers: buildHeaders(options.headers),
          address: pinned.address,
          family: pinned.family,
          connectTimeoutMs: o.connectTimeoutMs,
          headersTimeoutMs: o.headersTimeoutMs,
          signal: ac.signal,
        }),
        aborted,
      ]);
      hopRecord.status = res.status;
      const headers = res.headers;

      if (REDIRECT_STATUSES.has(res.status)) {
        res.close();
        const loc = headers['location'];
        if (!loc) return fail('redirect_invalid', url.toString(), { detail: 'missing_location' });
        if (hop + 1 > o.maxRedirects) return fail('too_many_redirects', url.toString());
        prev = { status: res.status, headers };
        base = url;
        current = loc;
        continue;
      }

      let text = '';
      let bytes = 0;
      if (method !== 'HEAD') {
        const chunks: Uint8Array[] = [];
        const it = res.body[Symbol.asyncIterator]();
        for (;;) {
          const n = await Promise.race([it.next(), aborted]);
          if (n.done) break;
          bytes += n.value.length;
          if (bytes > o.maxBodyBytes) {
            if (options.onOverflow === 'truncate') {
              chunks.push(n.value.subarray(0, n.value.length - (bytes - o.maxBodyBytes)));
              bytes = o.maxBodyBytes;
              break;
            }
            return fail('body_too_large', url.toString());
          }
          chunks.push(n.value);
        }
        text = new TextDecoder('utf-8').decode(Buffer.concat(chunks));
      }
      const retryAfterMs = parseRetryAfter(headers['retry-after']);
      const outcome = classifyResponse({
        status: res.status,
        headers,
        body: text,
        finalPath: url.pathname,
      });
      if (res.status === 429 || (res.status === 503 && retryAfterMs !== undefined)) {
        ctx.limiter?.penalise?.(host, retryAfterMs ?? 60_000);
      }
      ctx.log?.({ reason: outcome, host, hop });
      return {
        ok: true,
        outcome,
        status: res.status,
        url: url.toString(),
        headers,
        body: text,
        bytes,
        ...(res.status === 429
          ? { retryAfterMs: retryAfterMs ?? 60_000 }
          : retryAfterMs !== undefined
            ? { retryAfterMs }
            : {}),
        hops,
      };
    } catch (err) {
      const m = mapTransportError(err);
      return fail(m.reason, url.toString(), { detail: m.detail });
    } finally {
      clearTimeout(timer);
      res?.close();
      release?.();
    }
  }
}

function safeHost(u: string): string | undefined {
  try {
    return new URL(u).hostname;
  } catch {
    return undefined;
  }
}
