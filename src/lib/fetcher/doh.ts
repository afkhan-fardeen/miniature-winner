import { safeFetch } from './safe-fetch';
import type { FetchResult } from './types';

/** DNS-over-HTTPS (JSON API) TXT lookups through the SSRF-safe fetcher, for runtimes where UDP DNS is blocked. */
export const DOH_ENDPOINTS = [
  'https://cloudflare-dns.com/dns-query',
  'https://dns.google/resolve',
] as const;

export type DohFetch = (url: string) => Promise<FetchResult>;

const defaultFetch: DohFetch = (url) =>
  safeFetch(
    url,
    { verifiedHosts: [new URL(url).hostname] },
    {
      headers: { Accept: 'application/dns-json' },
      maxBodyBytes: 64 * 1024,
      totalTimeoutMs: 4000,
    },
  );

function dohError(code: string): Error {
  return Object.assign(new Error(`doh_${code}`), { code });
}

/** Extracts the character-strings of one TXT `data` field: `"a" "b"` -> ['a','b'] (unquoted data kept whole). */
export function parseTxtData(data: string): string[] {
  const parts = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) =>
    m[1]!.replace(/\\(["\\])/g, '$1'),
  );
  return parts.length > 0 ? parts : [data];
}

/**
 * Returns TXT records as chunk arrays. Rejects with `code` ENOTFOUND (NXDOMAIN), ENODATA (no TXT
 * answer) or EDOH (transport/protocol failure) so callers can tell a definite miss from an outage.
 */
export async function dohResolveTxt(
  endpoint: string,
  name: string,
  fetchFn: DohFetch = defaultFetch,
): Promise<string[][]> {
  const url = `${endpoint}?name=${encodeURIComponent(name)}&type=TXT`;
  const r = await fetchFn(url);
  if (!r.ok || r.status !== 200) throw dohError('EDOH');
  let j: { Status?: number; Answer?: { type?: number; data?: string }[] };
  try {
    j = JSON.parse(r.body);
  } catch {
    throw dohError('EDOH');
  }
  if (j.Status === 3) throw dohError('ENOTFOUND');
  if (j.Status !== 0) throw dohError('EDOH');
  const txt = (j.Answer ?? []).filter((a) => a.type === 16 && typeof a.data === 'string');
  if (txt.length === 0) throw dohError('ENODATA');
  return txt.map((a) => parseTxtData(a.data!));
}
