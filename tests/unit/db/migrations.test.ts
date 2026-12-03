import { describe, expect, it } from 'vitest';
import { createDb } from '../../db/harness';

describe('migrations', () => {
  it('apply cleanly in order', async () => {
    const db = await createDb();
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_tables where schemaname = 'public'`,
    );
    expect(r.rows[0]!.n).toBeGreaterThan(20);
  }, 120_000);
});
