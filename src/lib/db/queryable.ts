/** Minimal query surface shared by pg.Pool, pg.PoolClient and the PGlite test adapter. */
export interface Queryable {
  query<R extends object = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[] }>;
}

export async function one<R extends object>(
  db: Queryable,
  text: string,
  values?: unknown[],
): Promise<R | null> {
  const r = await db.query<R>(text, values);
  return r.rows[0] ?? null;
}
