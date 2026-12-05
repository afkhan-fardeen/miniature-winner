/**
 * Injected interfaces for work owned by other modules. Defaults are safe stubs so the UI runs with no
 * credentials; the engine, billing and notification agents supply real implementations.
 */
import {
  checkDnsTxt,
  createTxtResolvers,
  dnsRecordName,
  dnsRecordValue,
  generateVerificationToken,
  metaTagSnippet,
  runVerification,
  type CheckOutcome,
  type TxtResolver,
  type VerifyMethod,
} from '@/lib/security';
import { safeFetch, type FetchResult } from '@/lib/fetcher';
import { logVerification } from '@/lib/observability';
import type { PlanTier, ScanProgress } from './types';

/** First-scan trigger (engine). */
export interface ScanService {
  startFirstScan(siteId: string): Promise<{ started: boolean }>;
  getProgress(siteId: string): Promise<ScanProgress>;
  runScanNow(siteId: string): Promise<{ started: boolean; reason?: 'cooldown' | 'running' }>;
}

/** Polar checkout and portal links (billing). Entitlements never come from here, only from the verified webhook. */
export interface CheckoutLinks {
  checkoutUrl(plan: PlanTier, orgId: string): Promise<string | null>;
  portalUrl(orgId: string): Promise<string | null>;
}

export interface TestEmailSender {
  sendTest(
    to: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'invalid_address' | 'rate_limited' }>;
}

export interface VerificationInstructions {
  token: string;
  dns: { name: string; type: 'TXT'; value: string };
  meta: { snippet: string };
}

export function instructionsFor(host: string, token: string): VerificationInstructions {
  return {
    token,
    dns: { name: dnsRecordName(host), type: 'TXT', value: dnsRecordValue(token) },
    meta: { snippet: metaTagSnippet(token) },
  };
}

export interface VerificationService {
  newToken(): string;
  check(args: {
    host: string;
    token: string;
    tokenCreatedAt: number;
    method: VerifyMethod;
  }): Promise<{
    outcome: CheckOutcome;
    method?: VerifyMethod;
    detail?: string;
    /** Machine-readable reason when not verified: txt_absent, meta_absent, dns_unavailable, locked,
     *  redirect_external, blocked, timeout, status_NNN, token_expired, or a fetch error reason. */
    reason?: string;
  }>;
}

/** Real implementation over src/lib/security: DNS TXT via two public resolvers, meta tag via safeFetch. */
export function createVerificationService(
  deps: {
    txtResolvers?: TxtResolver[];
    fetchHomepage?: (url: string, hosts: string[]) => Promise<FetchResult>;
  } = {},
): VerificationService {
  const txtResolvers = deps.txtResolvers ?? createTxtResolvers();
  const fetchHomepage =
    deps.fetchHomepage ??
    ((url: string, hosts: string[]) => safeFetch(url, { verifiedHosts: hosts }));
  return {
    newToken: () => generateVerificationToken(),
    async check({ host, token, tokenCreatedAt, method }) {
      const r = await runVerification({
        host,
        token,
        tokenCreatedAt,
        methods: [method],
        deps: { txtResolvers, fetchHomepage },
      });
      const detail = Object.values(r.results)[0]?.detail;
      const reason = r.outcome === 'verified' ? undefined : (detail ?? r.reason);
      logVerification({ method, outcome: r.outcome, reason });
      return { outcome: r.outcome, method: r.method, detail, reason };
    },
  };
}

export { checkDnsTxt };
