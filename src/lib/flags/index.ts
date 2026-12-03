/**
 * Feature flags and kill switches (10-cicd.md "Feature flags").
 * Backed by public.system_flags (key text, value jsonb) read as the `engine` role, cached for 60 s per process.
 * The SQL queue functions also read `monitoring.enabled` directly, so flipping it stops job claiming within one tick
 * regardless of this cache.
 */
import { one, type Queryable } from '@/lib/db/queryable';

export const FLAG_DEFAULTS = {
  'monitoring.enabled': true,
  'alerts.email.enabled': true,
  'billing.enforce_limits': true,
  'public_scan.enabled': false,
  'engine.image_checks': true,
} as const;

export type FlagKey = keyof typeof FLAG_DEFAULTS;

export const FLAG_TTL_MS = 60_000;

const cache = new Map<string, { value: boolean; at: number }>();

export function clearFlagCache(): void {
  cache.clear();
}

/** Coerce a jsonb value to boolean; anything unparseable falls back to the default (fail to the safe default). */
function toBool(v: unknown, fallback: boolean): boolean {
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  return fallback;
}

export async function getFlag(
  db: Queryable,
  key: string,
  fallback: boolean,
  now: number = Date.now(),
): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && now - hit.at < FLAG_TTL_MS) return hit.value;
  let value = fallback;
  try {
    const row = await one<{ value: unknown }>(
      db,
      'select value from public.system_flags where key = $1',
      [key],
    );
    value = row ? toBool(row.value, fallback) : fallback;
  } catch {
    // Database unreachable: serve a stale value if we have one, else the default.
    if (hit) return hit.value;
  }
  cache.set(key, { value, at: now });
  return value;
}

export function isEnabled(db: Queryable, key: FlagKey): Promise<boolean> {
  return getFlag(db, key, FLAG_DEFAULTS[key]);
}

/** Global kill switch: when false, workers must not claim jobs. */
export function isMonitoringEnabled(db: Queryable): Promise<boolean> {
  return isEnabled(db, 'monitoring.enabled');
}

/** Per-site pause during an incident or abuse report. Default: not paused. */
export async function isSitePaused(db: Queryable, siteId: string): Promise<boolean> {
  return getFlag(db, `monitoring.site_paused:${siteId}`, false);
}

/**
 * Flip a flag. Invalidates the local cache; other instances pick it up within FLAG_TTL_MS.
 * Callers are responsible for writing an audit_log entry for operator-initiated changes.
 */
export async function setFlag(db: Queryable, key: string, value: boolean): Promise<void> {
  await db.query(
    `insert into public.system_flags (key, value) values ($1, to_jsonb($2::boolean))
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, value],
  );
  cache.delete(key);
}
