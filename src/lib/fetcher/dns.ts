import { promises as dns } from 'node:dns';
import type { DnsResolver, ResolvedAddress } from './types';

/** Default resolver: A + AAAA via the system resolver, following CNAMEs. */
export const systemResolver: DnsResolver = async (hostname) => {
  const [a, aaaa] = await Promise.allSettled([dns.resolve4(hostname), dns.resolve6(hostname)]);
  const out: ResolvedAddress[] = [];
  if (a.status === 'fulfilled') for (const address of a.value) out.push({ address, family: 4 });
  if (aaaa.status === 'fulfilled')
    for (const address of aaaa.value) out.push({ address, family: 6 });
  if (out.length === 0) {
    const err = (
      a.status === 'rejected' ? a.reason : aaaa.status === 'rejected' ? aaaa.reason : null
    ) as (Error & { code?: string }) | null;
    if (err && err.code && !['ENOTFOUND', 'ENODATA'].includes(err.code)) throw err;
  }
  return out;
};
