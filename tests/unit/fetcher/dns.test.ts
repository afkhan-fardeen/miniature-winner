import { afterEach, describe, expect, it, vi } from 'vitest';
import { promises as dns } from 'node:dns';
import { systemResolver } from '@/lib/fetcher/dns';

afterEach(() => vi.restoreAllMocks());
const err = (code: string) => Object.assign(new Error(code), { code });

describe('URL-12 system resolver', () => {
  it('returns A and AAAA records', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['93.184.216.34']);
    vi.spyOn(dns, 'resolve6').mockResolvedValue(['2606:2800:220:1::1']);
    expect(await systemResolver('x.example.com')).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]);
  });
  it('one family failing is fine; not-found yields no records', async () => {
    vi.spyOn(dns, 'resolve4').mockResolvedValue(['93.184.216.34']);
    vi.spyOn(dns, 'resolve6').mockRejectedValue(err('ENODATA'));
    expect(await systemResolver('x.example.com')).toHaveLength(1);
    vi.spyOn(dns, 'resolve4').mockRejectedValue(err('ENOTFOUND'));
    expect(await systemResolver('x.example.com')).toEqual([]);
  });
  it('real resolver failures (timeout, refused) are thrown', async () => {
    vi.spyOn(dns, 'resolve4').mockRejectedValue(err('ETIMEOUT'));
    vi.spyOn(dns, 'resolve6').mockRejectedValue(err('ETIMEOUT'));
    await expect(systemResolver('x.example.com')).rejects.toThrow();
    vi.spyOn(dns, 'resolve4').mockRejectedValue(new Error('no code'));
    vi.spyOn(dns, 'resolve6').mockResolvedValue([]);
    expect(await systemResolver('x.example.com')).toEqual([]);
  });
});
