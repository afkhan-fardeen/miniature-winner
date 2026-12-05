import { brand } from '@/config/brand';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliCompressSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeTransport } from '@/lib/fetcher/transport';
import { safeFetch } from '@/lib/fetcher/safe-fetch';
import { fakeResolver, gz } from './helpers';

let server: http.Server;
let port: number;
const seen: Array<{ host?: string; ua?: string; cookie?: string }> = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seen.push({
      host: req.headers.host,
      ua: req.headers['user-agent'],
      cookie: req.headers.cookie,
    });
    if (req.url === '/gzip') {
      res.setHeader('content-encoding', 'gzip');
      res.end(gz('hello gzip'));
    } else if (req.url === '/br') {
      res.setHeader('content-encoding', 'br');
      res.end(brotliCompressSync(Buffer.from('hello br')));
    } else if (req.url === '/bomb') {
      res.setHeader('content-encoding', 'gzip');
      res.end(gz('0'.repeat(20_000_000)));
    } else if (req.url === '/hang') {
      /* never respond */
    } else if (req.url === '/redir') {
      res.statusCode = 302;
      res.setHeader('location', '/x');
      res.setHeader('set-cookie', 'a=b');
      res.end();
    } else res.end('plain');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const req = (path: string, over: Partial<Parameters<typeof nodeTransport>[0]> = {}) => ({
  url: new URL(`http://pinned.example.test:${port}${path}`),
  method: 'GET' as const,
  headers: {
    'User-Agent': brand.userAgent,
    'Accept-Encoding': 'gzip, br',
  },
  address: '127.0.0.1',
  family: 4 as const,
  connectTimeoutMs: 1000,
  headersTimeoutMs: 1000,
  signal: new AbortController().signal,
  ...over,
});
const read = async (b: AsyncIterable<Uint8Array>) => {
  const parts: Buffer[] = [];
  for await (const c of b) parts.push(Buffer.from(c));
  return Buffer.concat(parts).toString();
};

describe('nodeTransport (real sockets, loopback server, no DNS)', () => {
  it('SEC-04 connects to the pinned address while sending the original Host (hostname does not resolve)', async () => {
    const res = await nodeTransport(req('/'));
    expect(await read(res.body)).toBe('plain');
    expect(seen.at(-1)?.host).toBe(`pinned.example.test:${port}`);
    expect(seen.at(-1)?.cookie).toBeUndefined();
  });
  it('decompresses gzip and br', async () => {
    expect(await read((await nodeTransport(req('/gzip'))).body)).toBe('hello gzip');
    expect(await read((await nodeTransport(req('/br'))).body)).toBe('hello br');
  });
  it('SEC-09 aborts a 100:1+ decompression bomb', async () => {
    const res = await nodeTransport(req('/bomb'));
    await expect(read(res.body)).rejects.toThrow('decompression_ratio_exceeded');
  });
  it('headers timeout', async () => {
    await expect(nodeTransport(req('/hang', { headersTimeoutMs: 50 }))).rejects.toThrow(
      'headers_timeout',
    );
  });
  it('connect error on a closed port', async () => {
    await expect(
      nodeTransport(req('/', { url: new URL('http://pinned.example.test:1/') })),
    ).rejects.toBeTruthy();
  });
  it('end to end through safeFetch with the loopback test allowlist: bomb returns body_too_large', async () => {
    // default port check forbids :port URLs, so exercise via transport wrapper that rewrites the port
    const transport = (r: Parameters<typeof nodeTransport>[0]) => {
      const u = new URL(r.url);
      u.protocol = 'http:';
      u.port = String(port);
      return nodeTransport({ ...r, url: u });
    };
    const { resolver } = fakeResolver({ 't-1.fakestore.test': ['127.0.0.1'] });
    const ctx = {
      verifiedHosts: ['t-1.fakestore.test'],
      resolver,
      transport,
      testLoopbackSuffix: 'fakestore.test',
    };
    expect(await safeFetch('http://t-1.fakestore.test/bomb', ctx)).toMatchObject({
      ok: false,
      reason: 'body_too_large',
    });
    expect(await safeFetch('http://t-1.fakestore.test/gzip', ctx)).toMatchObject({
      ok: true,
      body: 'hello gzip',
    });
    expect(
      await safeFetch('http://t-1.fakestore.test/hang', ctx, { headersTimeoutMs: 50 }),
    ).toMatchObject({ reason: 'timeout' });
  });
});
