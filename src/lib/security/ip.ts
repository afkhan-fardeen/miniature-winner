import { isIP } from 'node:net';

/** Parses an IPv4 dotted quad into 4 bytes. Strict: only canonical decimal octets. */
export function parseIPv4(input: string): number[] | null {
  const parts = input.split('.');
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    bytes.push(n);
  }
  return bytes;
}

/** Parses an IPv6 address (optionally with embedded dotted quad) into 16 bytes. */
export function parseIPv6(input: string): number[] | null {
  let s = input;
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const zone = s.indexOf('%');
  if (zone !== -1) s = s.slice(0, zone);
  if (isIP(s) !== 6) return null;

  let tail: number[] = [];
  const lastColon = s.lastIndexOf(':');
  const last = s.slice(lastColon + 1);
  if (last.includes('.')) {
    const v4 = parseIPv4(last);
    if (!v4) return null;
    tail = v4;
    s = s.slice(0, lastColon + 1) + '0:0';
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toGroups = (h: string) => (h === '' ? [] : h.split(':'));
  const head = toGroups(halves[0] ?? '');
  const rest = halves.length === 2 ? toGroups(halves[1] ?? '') : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill('0'), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  if (tail.length === 4) {
    bytes[12] = tail[0]!;
    bytes[13] = tail[1]!;
    bytes[14] = tail[2]!;
    bytes[15] = tail[3]!;
  }
  return bytes;
}

function inCidr(bytes: number[], base: number[], prefix: number): boolean {
  let bits = prefix;
  for (let i = 0; i < base.length && bits > 0; i++) {
    const take = Math.min(8, bits);
    const mask = (0xff << (8 - take)) & 0xff;
    if (((bytes[i] ?? 0) & mask) !== ((base[i] ?? 0) & mask)) return false;
    bits -= take;
  }
  return true;
}

const v4 = (s: string) => parseIPv4(s)!;
const v6 = (s: string) => parseIPv6(s)!;

/** IPv4 block list (05-security.md) plus 192.88.99.0/24 (6to4 relay, deprecated) and 255.255.255.255 via 240/4. */
const IPV4_BLOCKED: Array<[number[], number]> = [
  [v4('0.0.0.0'), 8],
  [v4('10.0.0.0'), 8],
  [v4('100.64.0.0'), 10],
  [v4('127.0.0.0'), 8],
  [v4('169.254.0.0'), 16],
  [v4('172.16.0.0'), 12],
  [v4('192.0.0.0'), 24],
  [v4('192.0.2.0'), 24],
  [v4('192.88.99.0'), 24],
  [v4('192.168.0.0'), 16],
  [v4('198.18.0.0'), 15],
  [v4('198.51.100.0'), 24],
  [v4('203.0.113.0'), 24],
  [v4('224.0.0.0'), 4],
  [v4('240.0.0.0'), 4],
];

/**
 * IPv6 block list. Superset of the plan: also ::/96 (IPv4-compatible, covers :: and ::1),
 * fec0::/10 (deprecated site-local), 64:ff9b:1::/48 (local-use NAT64), 100::/64 (discard).
 */
const IPV6_BLOCKED: Array<[number[], number]> = [
  [v6('::'), 96],
  [v6('fc00::'), 7],
  [v6('fe80::'), 10],
  [v6('fec0::'), 10],
  [v6('ff00::'), 8],
  [v6('2001:db8::'), 32],
  [v6('2001::'), 32],
  [v6('2002::'), 16],
  [v6('100::'), 64],
  [v6('64:ff9b:1::'), 48],
];

export function isBlockedIPv4Bytes(bytes: number[]): boolean {
  return IPV4_BLOCKED.some(([base, p]) => inCidr(bytes, base, p));
}

/**
 * True when the textual address is not safe to connect to. Unparseable input is blocked.
 * IPv4-mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96) addresses are unwrapped and the inner IPv4 re-checked.
 */
export function isBlockedAddress(address: string): boolean {
  const kind = isIP(address.startsWith('[') ? address.slice(1, -1) : address);
  if (kind === 4) {
    const b = parseIPv4(address);
    return b === null || isBlockedIPv4Bytes(b);
  }
  if (kind === 6) {
    const b = parseIPv6(address);
    if (b === null) return true;
    const mapped = inCidr(b, v6('::ffff:0:0'), 96);
    const nat64 = inCidr(b, v6('64:ff9b::'), 96);
    if (mapped || nat64) return isBlockedIPv4Bytes(b.slice(12, 16));
    return IPV6_BLOCKED.some(([base, p]) => inCidr(b, base, p));
  }
  return true;
}
