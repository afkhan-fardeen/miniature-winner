import type { Pool } from 'pg';
import type { Queryable } from '@/lib/db/queryable';

export type WithTransaction = <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;

/** Runs fn in one transaction on a dedicated pooled client; rolls back on error. */
export function pgTransaction(pool: Pool): WithTransaction {
  return async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  };
}
