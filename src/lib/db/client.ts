/**
 * Client factories.
 *  - createUserClient: supabase-js scoped to ONE end user. Row Level Security is the authorisation layer.
 *  - getEnginePool / getBillingPool: direct Postgres over the Supabase transaction pooler as least-privilege roles.
 * There is deliberately no service-role client here (03-data.md: the service key never ships in the deployed app).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Pool, type PoolConfig } from 'pg';
import type { Database } from './types';

export type UserClient = SupabaseClient<Database>;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export interface UserClientOptions {
  /** The signed-in user's access token (JWT). Required: an anonymous client could read nothing anyway. */
  accessToken: string;
  url?: string;
  anonKey?: string;
}

/**
 * Per-request client. Never cache across requests or users. Never accept an org id for authorisation:
 * load rows by id through this client and let RLS decide.
 */
export function createUserClient(opts: UserClientOptions): UserClient {
  const url = opts.url ?? requireEnv('NEXT_PUBLIC_SUPABASE_URL');
  const anonKey = opts.anonKey ?? requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${opts.accessToken}` } },
  });
}

/** Per-instance pool size cap from 02-architecture.md (Vercel allows 1,024 descriptors per instance, shared). */
export const ENGINE_POOL_MAX = 5;

function poolConfig(connectionString: string, max: number, application_name: string): PoolConfig {
  return {
    connectionString,
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 30_000, // matches the 30 s hard cap on a job
    application_name,
    // (verify) Supabase pooler requires TLS; provide the CA via the connection string (sslmode=verify-full) in production.
  };
}

const pools = new Map<string, Pool>();

function getPool(envName: string, max: number, appName: string): Pool {
  const existing = pools.get(envName);
  if (existing) return existing;
  const pool = new Pool(poolConfig(requireEnv(envName), max, appName));
  // An idle client error must not crash the function; the pool replaces the client.
  pool.on('error', () => undefined);
  pools.set(envName, pool);
  return pool;
}

/** Engine role: tick and worker routes. Pool of 5 per instance. */
export function getEnginePool(): Pool {
  return getPool('DATABASE_URL_ENGINE', ENGINE_POOL_MAX, 'klyroo-engine');
}

/** Billing role: Polar webhook route only. Small pool; webhooks are low volume. */
export function getBillingPool(): Pool {
  return getPool('DATABASE_URL_BILLING', 2, 'klyroo-billing');
}

/** Test hook and graceful shutdown. */
export async function closePools(): Promise<void> {
  const all = [...pools.values()];
  pools.clear();
  await Promise.all(all.map((p) => p.end()));
}
