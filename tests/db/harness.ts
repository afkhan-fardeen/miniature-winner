/**
 * Embedded-Postgres harness for database tests. Uses PGlite (Postgres 17 compiled to WASM) so migrations,
 * RLS, triggers and SQL functions run for real without Docker. It is a stand-in for local Supabase:
 * bootstrap.sql recreates the pieces Supabase provides (roles, auth.users, auth.uid()).
 * Not covered by PGlite: pg_cron, PostgREST, real connection roles/pooling (see docs in tests/db/README in handoff).
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
export const MIGRATIONS_DIR = join(ROOT, 'supabase', 'migrations');

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export const USERS = {
  a: 'aaaaaaaa-0000-0000-0000-000000000001', // owner of Org A
  aMember: 'aaaaaaaa-0000-0000-0000-000000000002',
  aViewer: 'aaaaaaaa-0000-0000-0000-000000000003',
  b: 'bbbbbbbb-0000-0000-0000-000000000001', // owner of Org B
} as const;
export const ORG_A = 'aaaaaaaa-1111-0000-0000-000000000001';
export const ORG_B = 'bbbbbbbb-1111-0000-0000-000000000001';
export const SITE_A = 'aaaaaaaa-2222-0000-0000-000000000001';
export const SITE_B = 'bbbbbbbb-2222-0000-0000-000000000001';

export async function createDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(__dirname, 'bootstrap.sql'), 'utf8'));
  for (const f of migrationFiles()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return db;
}

/** Fixture: two orgs, users, entitlements, verified sites, one resource and issue each. Runs as superuser. */
export async function seedTwoTenants(db: PGlite): Promise<void> {
  await db.exec(`
    insert into auth.users (id, email) values
      ('${USERS.a}', 'a@example.test'), ('${USERS.aMember}', 'am@example.test'),
      ('${USERS.aViewer}', 'av@example.test'), ('${USERS.b}', 'b@example.test');
    insert into public.orgs (id, name) values ('${ORG_A}', 'Org A'), ('${ORG_B}', 'Org B');
    insert into public.org_members (org_id, user_id, role) values
      ('${ORG_A}', '${USERS.a}', 'owner'), ('${ORG_A}', '${USERS.aMember}', 'member'),
      ('${ORG_A}', '${USERS.aViewer}', 'viewer'), ('${ORG_B}', '${USERS.b}', 'owner');
    select public.apply_plan('${ORG_A}', 'starter', 'sub_a');
    select public.apply_plan('${ORG_B}', 'growth', 'sub_b');
    insert into public.sites (id, org_id, domain, status) values
      ('${SITE_A}', '${ORG_A}', 'shop-a.example.com', 'verified'),
      ('${SITE_B}', '${ORG_B}', 'shop-b.example.com', 'verified');
  `);
}

type Row = Record<string, unknown>;

/** Run SQL as an RLS-scoped end user (role authenticated, auth.uid() = userId). Always resets the role. */
export async function asUser<T extends Row = Row>(
  db: PGlite,
  userId: string | null,
  sql: string,
  role: 'authenticated' | 'anon' = 'authenticated',
): Promise<{ rows: T[]; affectedRows: number }> {
  await db.exec(
    `set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ''}', false);`,
  );
  try {
    const r = await db.query<T>(sql);
    return { rows: r.rows, affectedRows: r.affectedRows ?? 0 };
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** Run SQL as one of the server roles (engine | billing). Always resets the role. */
export async function asRole<T extends Row = Row>(
  db: PGlite,
  role: 'engine' | 'billing',
  sql: string,
): Promise<{ rows: T[]; affectedRows: number }> {
  await db.exec(`set role ${role};`);
  try {
    const r = await db.query<T>(sql);
    return { rows: r.rows, affectedRows: r.affectedRows ?? 0 };
  } finally {
    await db.exec('reset role;');
  }
}

/** Resolves to the error message if the statement throws, otherwise null. */
export async function errorOf(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
