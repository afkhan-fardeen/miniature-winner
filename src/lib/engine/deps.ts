import type { JobRow } from '@/lib/db/types';
import type { FetchContext, FetchOptions, FetchResult } from '@/lib/fetcher/types';
import type { EngineConfig } from './config';
import type { EngineDb } from './db';
import type { ImageProbe } from './detect';

export type FetchFn = (url: string, ctx: FetchContext, opts?: FetchOptions) => Promise<FetchResult>;

export interface EngineDeps {
  db: EngineDb;
  cfg: EngineConfig;
  /** Defaults to the SSRF-safe fetcher. Tests inject the fakestore transport via fetchCtx instead. */
  fetch?: FetchFn;
  /** Merged into every FetchContext (resolver, transport, testLoopbackSuffix). */
  fetchCtx?: Partial<FetchContext>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  rand: () => number;
  /** Control probes (06-reliability.md). false = our network is suspect: nothing is confirmed. */
  canary?: () => Promise<boolean>;
  /** Called when a job hits `dead` (Sentry hook). */
  onDead?: (job: JobRow, error: string) => void | Promise<void>;
  /** Called on unexpected job errors for logging/Sentry. */
  onError?: (job: JobRow, error: unknown) => void;
  /** One request per image URL per TTL window (IMG-06). Shared across jobs of one worker run. */
  imageCache: Map<string, { probe: ImageProbe; at: number }>;
}

export const IMAGE_CACHE_TTL_MS = 10 * 60_000;

export function defaultDeps(
  partial: Pick<EngineDeps, 'db' | 'cfg'> & Partial<EngineDeps>,
): EngineDeps {
  return {
    now: () => new Date(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    rand: Math.random,
    imageCache: new Map(),
    ...partial,
  };
}
