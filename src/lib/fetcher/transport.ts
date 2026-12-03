import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { Transform, pipeline } from 'node:stream';
import type { LookupFunction } from 'node:net';
import type { Transport, TransportRequest, TransportResponse } from './types';

/** Decompression ratio above which the stream is aborted (04-engine.md). */
export const MAX_DECOMPRESSION_RATIO = 100;

const KEPT_HEADERS = new Set([
  'content-type',
  'content-length',
  'content-encoding',
  'location',
  'retry-after',
  'etag',
  'last-modified',
  'cache-control',
  'cf-mitigated',
  'server',
  'x-robots-tag',
  'content-range',
]);

class RatioGuard {
  compressed = 0;
  inflated = 0;
  check(): void {
    if (this.inflated > 65536 && this.inflated > this.compressed * MAX_DECOMPRESSION_RATIO) {
      throw new Error('decompression_ratio_exceeded');
    }
  }
}

function decode(res: http.IncomingMessage, guard: RatioGuard): AsyncIterable<Uint8Array> {
  const enc = String(res.headers['content-encoding'] ?? '')
    .toLowerCase()
    .trim();
  const counter = new Transform({
    transform(chunk: Buffer, _e, cb) {
      guard.compressed += chunk.length;
      cb(null, chunk);
    },
  });
  const stages: NodeJS.ReadWriteStream[] = [counter];
  if (enc === 'gzip' || enc === 'x-gzip') stages.push(zlib.createGunzip());
  else if (enc === 'br') stages.push(zlib.createBrotliDecompress());
  else if (enc === 'deflate') stages.push(zlib.createInflate());
  const last = stages[stages.length - 1]!;
  pipeline(res, ...(stages as [NodeJS.ReadWriteStream]), () => undefined);
  return (async function* () {
    for await (const chunk of last as AsyncIterable<Buffer>) {
      guard.inflated += chunk.length;
      guard.check();
      yield chunk;
    }
  })();
}

/**
 * Real transport on node:http(s). Connects to the pinned address through a custom `lookup`
 * (no DNS at connect time), sends Host and SNI for the original hostname, keeps certificate
 * verification on, never reuses sockets, and decompresses gzip/br/deflate with a ratio guard.
 */
export const nodeTransport: Transport = (req: TransportRequest) =>
  new Promise<TransportResponse>((resolve, reject) => {
    const { url } = req;
    const secure = url.protocol === 'https:';
    const lookup: LookupFunction = (_host, options, cb) => {
      const family = req.family;
      if ((options as { all?: boolean }).all) {
        (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
          { address: req.address, family },
        ]);
      } else {
        cb(null, req.address, family);
      }
    };
    const mod = secure ? https : http;
    const hostHeader = url.host; // default ports only, so no port suffix
    const clientReq = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (secure ? 443 : 80),
        path: url.pathname + url.search,
        method: req.method,
        headers: { ...req.headers, Host: hostHeader },
        lookup,
        agent: false,
        servername: secure ? url.hostname : undefined,
        rejectUnauthorized: true,
        autoSelectFamily: false,
        signal: req.signal,
      } as https.RequestOptions,
      (res) => {
        clearTimeout(headersTimer);
        const guard = new RatioGuard();
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (KEPT_HEADERS.has(k) && v !== undefined)
            headers[k] = Array.isArray(v) ? v.join(', ') : v;
        }
        resolve({
          status: res.statusCode ?? 0,
          headers,
          body: decode(res, guard),
          close: () => {
            res.destroy();
            clientReq.destroy();
          },
        });
      },
    );
    const connectTimer = setTimeout(
      () => clientReq.destroy(new Error('connect_timeout')),
      req.connectTimeoutMs,
    );
    clientReq.once('socket', (socket) => {
      const clear = () => clearTimeout(connectTimer);
      if (socket.connecting) socket.once(secure ? 'secureConnect' : 'connect', clear);
      else clear();
    });
    const headersTimer = setTimeout(
      () => clientReq.destroy(new Error('headers_timeout')),
      req.headersTimeoutMs,
    );
    clientReq.on('error', (err) => {
      clearTimeout(connectTimer);
      clearTimeout(headersTimer);
      reject(err);
    });
    clientReq.end();
  });
