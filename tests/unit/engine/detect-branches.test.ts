import { describe, expect, it } from 'vitest';
import { classifyImage, needsRangeFallback, InfraError } from '@/lib/engine/detect';
import type { FetchResult } from '@/lib/fetcher/types';

const ok = (
  status: number,
  headers: Record<string, string> = {},
  outcome: 'ok' | 'blocked' | 'locked' | 'inconclusive' = 'ok',
): FetchResult => ({
  ok: true,
  outcome,
  status,
  url: 'https://a.test/i.png',
  headers,
  body: '',
  bytes: 0,
  hops: [],
});
const bad = (reason: string, retryAt?: number) =>
  ({ ok: false, reason, url: 'x', hops: [], retryAt }) as unknown as FetchResult;

describe('IMG-03 classifyImage and range fallback', () => {
  it('needsRangeFallback', () => {
    expect(needsRangeFallback(bad('timeout'))).toBe(false);
    for (const s of [403, 405, 501]) expect(needsRangeFallback(ok(s))).toBe(true);
    expect(needsRangeFallback(ok(200))).toBe(true);
    expect(needsRangeFallback(ok(200, { 'content-type': 'image/png' }))).toBe(false);
    expect(needsRangeFallback(ok(404))).toBe(false);
  });
  it('fetch failures: deferred and unknown reasons are infra, timeout and network are transient', () => {
    expect(() => classifyImage(bad('deferred', 5))).toThrow(InfraError);
    expect(() => classifyImage(bad('invalid_url'))).toThrow(InfraError);
    expect(classifyImage(bad('timeout'))).toMatchObject({ reason: 'timeout', transient: true });
    expect(classifyImage(bad('connect_error'))).toMatchObject({ reason: 'network' });
  });
  it('blocked, locked and 429 are not image problems', () => {
    expect(classifyImage(ok(403, {}, 'blocked'))).toMatchObject({ ok: true, blocked: true });
    expect(classifyImage(ok(200, {}, 'locked'))).toMatchObject({ ok: true, blocked: true });
    expect(classifyImage(ok(429))).toMatchObject({ ok: true, blocked: true });
  });
  it('status, content type and size', () => {
    expect(classifyImage(ok(503))).toMatchObject({ ok: false, transient: true });
    expect(classifyImage(ok(404))).toMatchObject({ ok: false, reason: 'status', transient: false });
    expect(classifyImage(ok(301))).toMatchObject({ ok: false, reason: 'status' });
    expect(classifyImage(ok(200, { 'content-type': 'text/html' }))).toMatchObject({
      reason: 'not_image',
    });
    expect(
      classifyImage(ok(200, { 'content-type': 'image/png', 'content-length': '50' })),
    ).toMatchObject({ reason: 'empty' });
    expect(
      classifyImage(ok(200, { 'content-type': 'IMAGE/PNG', 'content-length': '5000' })),
    ).toEqual({ ok: true, status: 200 });
    expect(classifyImage(ok(200, { 'content-type': 'image/png' }))).toEqual({
      ok: true,
      status: 200,
    });
  });
});
