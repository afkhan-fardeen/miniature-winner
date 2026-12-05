import { describe, expect, it } from 'vitest';
import { isBlockedAddress, parseIPv6 } from '@/lib/security/ip';

describe('SEC-01/02 isBlockedAddress', () => {
  const blocked = [
    '0.0.0.0',
    '10.255.255.255',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.5',
    '192.168.0.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fc00::1',
    'fd00:ec2::254',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2002:c0a8:0101::1',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '::ffff:10.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b::a00:1',
    '::127.0.0.1',
    '[::1]',
    'not-an-ip',
    '',
  ];
  it.each(blocked)('blocks %s', (a) => expect(isBlockedAddress(a)).toBe(true));

  const allowed = [
    '93.184.216.34',
    '8.8.8.8',
    '1.1.1.1',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '198.17.255.255',
    '198.20.0.1',
    '2606:4700:4700::1111',
    '2a00:1450:4009:81f::200e',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
  ];
  it.each(allowed)('allows %s', (a) => expect(isBlockedAddress(a)).toBe(false));

  it('parses embedded dotted quads and compression', () => {
    expect(parseIPv6('::ffff:1.2.3.4')?.slice(10)).toEqual([0xff, 0xff, 1, 2, 3, 4]);
    expect(parseIPv6('1::')?.length).toBe(16);
    expect(parseIPv6('1:2:3:4:5:6:7:8:9')).toBeNull();
  });
});

describe('SEC-01 parser edge cases', () => {
  it('parseIPv4 rejects non-canonical forms', async () => {
    const { parseIPv4 } = await import('@/lib/security/ip');
    for (const s of ['1.2.3', '1.2.3.4.5', '01.2.3.4', '256.1.1.1', '1.2.3.x', '1..2.3', ''])
      expect(parseIPv4(s)).toBeNull();
    expect(parseIPv4('1.2.3.4')).toEqual([1, 2, 3, 4]);
  });
  it('parseIPv6 handles brackets, zones, embedded v4 and malformed input', () => {
    expect(parseIPv6('[::1]')).toHaveLength(16);
    expect(parseIPv6('fe80::1%eth0')).toHaveLength(16);
    expect(parseIPv6('::ffff:1.2.3.4')!.slice(12)).toEqual([1, 2, 3, 4]);
    expect(parseIPv6('::ffff:1.2.3.999')).toBeNull();
    expect(parseIPv6('1.2.3.4')).toBeNull();
    expect(parseIPv6('1:2:3:4:5:6:7:8')).toHaveLength(16);
    expect(parseIPv6('1::2::3')).toBeNull();
  });
  it('isBlockedAddress unwraps mapped/NAT64, handles brackets and rejects garbage', () => {
    expect(isBlockedAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedAddress('::ffff:8.8.8.8')).toBe(false);
    expect(isBlockedAddress('64:ff9b::7f00:1')).toBe(true);
    expect(isBlockedAddress('64:ff9b::808:808')).toBe(false);
    expect(isBlockedAddress('[::1]')).toBe(true);
    expect(isBlockedAddress('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedAddress('not-an-ip')).toBe(true);
    expect(isBlockedAddress('8.8.8.8')).toBe(false);
  });
});
