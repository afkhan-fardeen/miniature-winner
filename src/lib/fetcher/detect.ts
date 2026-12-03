import type { FetchOutcome } from './types';

const CHALLENGE_MARKERS = [
  /just a moment/i,
  /\/cdn-cgi\/challenge-platform/i,
  /checking your browser/i, // Shopify bot check wording (verify)
  /\/challenge\b/i,
];
const MAINTENANCE = /maintenance|temporarily unavailable|be right back/i;

/** Parses Retry-After (delta-seconds or HTTP-date) to milliseconds, clamped to 0..1h. */
export function parseRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  let ms: number;
  if (/^\d+$/.test(v)) ms = Number(v) * 1000;
  else {
    const t = Date.parse(v);
    if (Number.isNaN(t)) return undefined;
    ms = t - now;
  }
  return Math.min(Math.max(ms, 0), 3_600_000);
}

export interface ClassifyInput {
  status: number;
  headers: Record<string, string>;
  /** Decoded body (possibly truncated). Empty for HEAD. */
  body: string;
  finalPath: string;
}

/**
 * Classifies a final response. `blocked`, `locked` and `inconclusive` never create content issues.
 */
export function classifyResponse(i: ClassifyInput): FetchOutcome {
  const { status, headers, body, finalPath } = i;
  if (status === 429) return 'blocked';
  if (status === 403) {
    if ((headers['cf-mitigated'] ?? '').toLowerCase() === 'challenge') return 'blocked';
    if (CHALLENGE_MARKERS.some((r) => r.test(body))) return 'blocked';
  }
  if (finalPath === '/password' || finalPath.startsWith('/password/')) return 'locked';
  if (status === 200 && /<form[^>]*action=["']\/password["']/i.test(body)) return 'locked';
  if (status >= 500) {
    if (headers['retry-after'] !== undefined || MAINTENANCE.test(body)) return 'inconclusive';
  }
  return 'ok';
}
