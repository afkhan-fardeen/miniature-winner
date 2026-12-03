import { randomUUID } from 'node:crypto';
import { getEnginePool } from '@/lib/db';
import { engineConfig } from './config';
import { fromPool } from './db';
import { defaultDeps, type EngineDeps } from './deps';
import type { OutboxDrain } from './tick';

/** Production wiring: engine-role pool, default config, real fetcher. Used by the internal routes only. */
export function createRuntimeDeps(overrides: Partial<EngineDeps> = {}): EngineDeps {
  return defaultDeps({ db: fromPool(getEnginePool()), cfg: engineConfig(), ...overrides });
}

export function newWorkerId(): string {
  return `w-${randomUUID().slice(0, 8)}`;
}

/**
 * A4 contract: `@/lib/notifications` may export `createOutboxDrain(db): OutboxDrain`. Until it does, the tick skips the drain.
 */
export async function loadOutboxDrain(deps: EngineDeps): Promise<OutboxDrain | undefined> {
  try {
    const mod = (await import('@/lib/notifications')) as unknown as {
      createOutboxDrain?: (db: EngineDeps['db']) => OutboxDrain;
    };
    return mod.createOutboxDrain?.(deps.db);
  } catch {
    return undefined;
  }
}
