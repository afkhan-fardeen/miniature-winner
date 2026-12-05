import { brand } from '@/config/brand';

/** `KlyrooSentinel/1.0 (+<marketing host>/bot)`: renamed with the product, see src/config/brand.ts. */
export const USER_AGENT = brand.userAgent;

/** Shopify CDN hosts allowed for image checks only (additional hosts: verify). */
export const SHOPIFY_CDN_HOSTS = ['cdn.shopify.com'] as const;

export type FetchErrorReason =
  | 'invalid_url'
  | 'bad_scheme'
  | 'bad_port'
  | 'userinfo'
  | 'ip_literal'
  | 'invalid_host'
  | 'host_not_verified'
  | 'dns_failed'
  | 'dns_no_records'
  | 'dns_too_many_records'
  | 'blocked_address'
  | 'deferred'
  | 'timeout'
  | 'connect_error'
  | 'tls_error'
  | 'body_too_large'
  | 'redirect_loop'
  | 'too_many_redirects'
  | 'redirect_invalid';

/** Classification per 04-engine.md "Blocking, password and bot protection". */
export type FetchOutcome = 'ok' | 'redirect_external' | 'locked' | 'blocked' | 'inconclusive';

export interface Hop {
  url: string;
  status?: number;
  /** Address the socket was pinned to (never logged with bodies/headers). */
  address?: string;
}

export interface FetchSuccess {
  ok: true;
  outcome: FetchOutcome;
  status: number;
  /** Last URL actually requested. */
  url: string;
  /** Set when outcome is redirect_external: the destination that was recorded but not fetched. */
  destination?: string;
  headers: Record<string, string>;
  body: string;
  bytes: number;
  retryAfterMs?: number;
  hops: Hop[];
}

export interface FetchFailure {
  ok: false;
  reason: FetchErrorReason;
  url: string;
  detail?: string;
  /** For `deferred`: earliest time (ms since epoch) to retry. */
  retryAt?: number;
  hops: Hop[];
}

export type FetchResult = FetchSuccess | FetchFailure;

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}
export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportRequest {
  url: URL;
  method: 'GET' | 'HEAD';
  headers: Record<string, string>;
  /** Validated IP to connect to. Host header and TLS SNI use url.hostname. */
  address: string;
  family: 4 | 6;
  connectTimeoutMs: number;
  headersTimeoutMs: number;
  signal: AbortSignal;
}
export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  /** Decompressed body chunks. */
  body: AsyncIterable<Uint8Array>;
  close(): void;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export type LimiterDecision = { release(): void } | { deferUntil: number };
export interface HostLimiter {
  acquire(host: string): Promise<LimiterDecision>;
  /** Called on 429/503 so the limiter can back off. */
  penalise?(host: string, retryAfterMs: number): void;
}

export interface FetchContext {
  /** Primary host plus declared aliases (max 6). Compared after normalisation. */
  verifiedHosts: Iterable<string>;
  /** Also allow Shopify CDN hosts (image checks). */
  allowImageHosts?: boolean;
  resolver?: DnsResolver;
  transport?: Transport;
  limiter?: HostLimiter;
  /** Test-only; ignored in production (see isTestLoopbackAllowed). */
  testLoopbackSuffix?: string;
  log?: (event: { reason: string; host?: string; hop: number }) => void;
}

export interface FetchOptions {
  method?: 'GET' | 'HEAD';
  /** Extra request headers, e.g. Range, If-None-Match. User-Agent and Accept-Encoding cannot be overridden. */
  headers?: Record<string, string>;
  maxRedirects?: number; // default 5
  maxBodyBytes?: number; // default 1 MiB
  /** 'error' (default) returns body_too_large; 'truncate' returns what was read. */
  onOverflow?: 'error' | 'truncate';
  connectTimeoutMs?: number; // default 3000
  headersTimeoutMs?: number; // default 5000
  totalTimeoutMs?: number; // default 10000, per hop
  dnsTimeoutMs?: number; // default 2000
  maxDnsRecords?: number; // default 8
  allowHttp?: boolean; // default true
}
