/** Shared harness: PGlite with real migrations + FakeStore + engine deps. */
import type { PGlite } from '@electric-sql/pglite';
import { vi } from 'vitest';
import { engineConfig, type EngineConfig } from '@/lib/engine/config';
import type { EngineDb } from '@/lib/engine/db';
import { defaultDeps, type EngineDeps } from '@/lib/engine/deps';
import { runWorker } from '@/lib/engine/worker';
import { ORG_A, SITE_A, createDb, seedTwoTenants } from '../../db/harness';
import { FakeStore } from '../../fixtures/fakestore';

export { ORG_A, SITE_A };

// PGlite boots a full Postgres per test; allow for slow CI machines.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

export function pgDb(pg: PGlite): EngineDb {
  return {
    query: async (text, values) => ({
      rows: (await pg.query(text, values as unknown[])).rows as never[],
    }),
    transaction: (fn) =>
      pg.transaction((tx) =>
        fn({
          query: async (text, values) => ({
            rows: (await tx.query(text, values as unknown[])).rows as never[],
          }),
        }),
      ),
  };
}

export interface Env {
  pg: PGlite;
  store: FakeStore;
  deps: EngineDeps;
  sleeps: number[];
  q<T extends Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  addResource(
    path: string,
    o?: AddOpts,
  ): Promise<{ resourceId: string; checks: Record<string, string> }>;
  /** Run workers until nothing is runnable. Queued future jobs (confirmations) are pulled forward first when `pull`. */
  drain(o?: { pull?: boolean; rounds?: number }): Promise<void>;
  /** Make every check due now. */
  due(kind?: string): Promise<void>;
  /** Run enqueue_due_checks then drain. */
  sweep(o?: { pull?: boolean }): Promise<void>;
  issues(): Promise<
    {
      id: string;
      status: string;
      severity: string;
      fingerprint: string;
      detection_count: number;
      reopened_count: number;
      title: string;
      evidence: Record<string, unknown>;
    }[]
  >;
  alerts(): Promise<
    { kind: string; channel: string; dedupe_key: string; payload: Record<string, unknown> }[]
  >;
  /** Run SQL with triggers off (backdating timestamps). */
  raw(sql: string): Promise<void>;
}

export interface AddOpts {
  kind?: 'product' | 'collection' | 'page';
  watchlisted?: boolean;
  checks?: string[];
  source?: 'sitemap' | 'products_json';
  images?: string[];
}

export async function makeEnv(
  cfg: Partial<EngineConfig> = {},
  plan: 'starter' | 'growth' = 'starter',
): Promise<Env> {
  const pg = await createDb();
  await seedTwoTenants(pg);
  if (plan !== 'starter') await pg.exec(`select public.apply_plan('${ORG_A}', '${plan}', 'sub_a')`);
  const store = new FakeStore('shop-a.example.com');
  const sleeps: number[] = [];
  const deps = defaultDeps({
    db: pgDb(pg),
    cfg: engineConfig(cfg),
    fetchCtx: store.fetchCtx,
    sleep: async (ms) => void sleeps.push(ms),
    rand: () => 0.5,
  });
  let n = 0;
  const env: Env = {
    pg,
    store,
    deps,
    sleeps,
    q: async (sql, params) => (await pg.query(sql, params as unknown[])).rows as never[],
    async addResource(path, o = {}) {
      const rows = await env.q<{ id: string }>(
        `insert into public.resources (site_id, org_id, kind, url_path, is_watchlisted, source) values ($1, $2, $3::resource_kind, $4, $5, $6::resource_source) returning id::text as id`,
        [SITE_A, ORG_A, o.kind ?? 'product', path, o.watchlisted ?? false, o.source ?? 'sitemap'],
      );
      const resourceId = rows[0]!.id;
      const checks: Record<string, string> = {};
      for (const kind of o.checks ?? ['url']) {
        const c = await env.q<{ id: string }>(
          `insert into public.checks (site_id, org_id, resource_id, kind, interval_seconds, priority) values ($1, $2, $3, $4::check_kind, 900, ${o.watchlisted ? 10 : 100}) returning id::text as id`,
          [SITE_A, ORG_A, resourceId, kind],
        );
        checks[kind] = c[0]!.id;
      }
      for (const [i, src] of (o.images ?? []).entries()) {
        await env.q(
          `insert into public.resource_assets (resource_id, site_id, org_id, image_url, position, host) values ($1, $2, $3, $4, $5, $6)`,
          [resourceId, SITE_A, ORG_A, src, i, new URL(src).hostname],
        );
      }
      n++;
      return { resourceId, checks };
    },
    async drain(o = {}) {
      for (let round = 0; round < (o.rounds ?? 10); round++) {
        if (o.pull)
          await pg.exec(`update public.jobs set run_after = now() where status = 'queued'`);
        const s = await runWorker(deps, {
          workerId: `t${round}`,
          parallel: 1,
          stopClaimingMs: 60_000,
        });
        if (s.claimed === 0) return;
      }
    },
    async due(kind) {
      await pg.exec(
        `update public.checks set next_due_at = now() - interval '1 second' ${kind ? `where kind = '${kind}'` : ''}`,
      );
      await pg.exec(`delete from public.jobs where status = 'done'`); // new dedupe window for the next sweep
    },
    async sweep(o = {}) {
      await env.pg.query(`select public.enqueue_due_checks()`);
      await env.drain(o);
    },
    issues: () =>
      env.q(
        `select id::text as id, status::text as status, severity::text as severity, fingerprint, detection_count::int as detection_count, reopened_count::int as reopened_count, title, evidence from public.issues order by created_at`,
      ),
    alerts: () =>
      env.q(
        `select kind::text as kind, channel::text as channel, dedupe_key, payload from public.alerts_outbox order by created_at`,
      ),
    raw: async (sql) => {
      await pg.exec(
        `set session_replication_role = replica; ${sql}; set session_replication_role = origin;`,
      );
    },
  };
  void n;
  return env;
}
