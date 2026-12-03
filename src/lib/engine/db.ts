import type { Pool } from 'pg';
import type { Queryable } from '@/lib/db/queryable';

/** A Queryable that can run a function inside one transaction (pg Pool, or a PGlite adapter in tests). */
export interface EngineDb extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

/** Wrap a pg.Pool. Each transaction pins one client; rollback on throw. */
export function fromPool(pool: Pool): EngineDb {
  return {
    query: async (text, values) => {
      const r = await pool.query(text, values as unknown[]);
      return { rows: r.rows as never[] };
    },
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const tx: Queryable = {
          query: async (text, values) => {
            const r = await client.query(text, values as unknown[]);
            return { rows: r.rows as never[] };
          },
        };
        const out = await fn(tx);
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
