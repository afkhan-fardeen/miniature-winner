import { gzipSync } from 'node:zlib';
import type {
  DnsResolver,
  Transport,
  TransportRequest,
  TransportResponse,
} from '@/lib/fetcher/types';

export interface FakeRoute {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array | (() => AsyncIterable<Uint8Array>);
  hang?: boolean;
}

export function chunks(parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  return (async function* () {
    for (const p of parts) yield p;
  })();
}

/** Recording fake transport. Key is the request URL string. */
export function fakeTransport(
  routes: Record<string, FakeRoute | ((r: TransportRequest) => FakeRoute)>,
) {
  const calls: TransportRequest[] = [];
  const transport: Transport = async (req) => {
    calls.push(req);
    const entry = routes[req.url.toString()];
    if (!entry) throw Object.assign(new Error('no route'), { code: 'ECONNREFUSED' });
    const r = typeof entry === 'function' ? entry(req) : entry;
    if (r.hang) {
      await new Promise((_, rej) =>
        req.signal.addEventListener('abort', () =>
          rej(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        ),
      );
    }
    const b = r.body ?? '';
    const body: AsyncIterable<Uint8Array> =
      typeof b === 'function'
        ? b()
        : chunks([typeof b === 'string' ? new TextEncoder().encode(b) : b]);
    const res: TransportResponse = {
      status: r.status ?? 200,
      headers: r.headers ?? {},
      body,
      close: () => undefined,
    };
    return res;
  };
  return { transport, calls };
}

export function fakeResolver(map: Record<string, string[] | string[][]>) {
  const calls: string[] = [];
  const resolver: DnsResolver = async (host) => {
    calls.push(host);
    const entry = map[host];
    if (!entry) return [];
    // string[][] means a different answer per successive call (rebinding)
    const list = Array.isArray(entry[0])
      ? ((entry as string[][])[
          Math.min(calls.filter((h) => h === host).length - 1, entry.length - 1)
        ] ?? [])
      : (entry as string[]);
    return list.map((address) => ({ address, family: (address.includes(':') ? 6 : 4) as 4 | 6 }));
  };
  return { resolver, calls };
}

export const gz = (s: string) => new Uint8Array(gzipSync(Buffer.from(s)));
