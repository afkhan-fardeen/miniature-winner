/**
 * First-scan and "scan now" triggers plus progress for the scan screen. Runs over the engine role; callers must pass
 * `canAccess`, which asks the user-scoped repository (RLS) whether the signed-in user can see the site, so a site id
 * from another organisation never reaches the engine queries.
 */
import type { EngineDb } from './db';
import { ENGINE } from './config';
import { PRIORITY } from './schedule';

export interface ScanStage {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  count: number;
  total?: number;
}
export interface ScanProgressView {
  state: 'not_started' | 'running' | 'done';
  elapsedSeconds: number;
  stages: ScanStage[];
  slow: boolean;
  issuesFound: number;
  queued?: number;
  running?: number;
  lastActivityAgoS?: number | null;
  recent?: { kind: string; path: string; outcome: string; agoS: number }[];
}
export interface EngineScanService {
  startFirstScan(siteId: string): Promise<{ started: boolean }>;
  getProgress(siteId: string): Promise<ScanProgressView>;
  runScanNow(siteId: string): Promise<{ started: boolean; reason?: 'cooldown' | 'running' }>;
}

export const SCAN_NOW_COOLDOWN_S = 600;
/** Progress is reported as slow after this long without completing. */
export const SLOW_SCAN_S = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAGES = [
  { key: 'discover', label: 'Discovering URLs', kinds: ['prs'] },
  { key: 'pages', label: 'Checking pages', kinds: ['url'] },
  { key: 'images', label: 'Checking images', kinds: ['img'] },
  { key: 'seo', label: 'Capturing SEO baseline', kinds: ['seo'] },
] as const;

const emptyProgress = (): ScanProgressView => ({
  state: 'not_started',
  elapsedSeconds: 0,
  stages: STAGES.map((s) => ({ key: s.key, label: s.label, status: 'pending', count: 0 })),
  slow: false,
  issuesFound: 0,
});

export function createEngineScanService(
  db: EngineDb,
  opts: {
    canAccess: (siteId: string) => Promise<boolean>;
    now?: () => Date;
    /** Defaults to the DB-backed limiter via public.rate_limit_hit. */
    allowScanNow?: (siteId: string) => Promise<boolean>;
  },
): EngineScanService {
  const now = opts.now ?? (() => new Date());
  const ok = async (siteId: string) => UUID.test(siteId) && (await opts.canAccess(siteId));
  const allowScanNow =
    opts.allowScanNow ??
    (async (siteId: string) => {
      const r = await db.query<{ ok: boolean }>(
        'select public.rate_limit_hit($1::text, 1, $2::int) as ok',
        [`scan-now:${siteId}`, SCAN_NOW_COOLDOWN_S],
      );
      return r.rows[0]?.ok === true;
    });

  return {
    async startFirstScan(siteId) {
      if (!(await ok(siteId))) return { started: false };
      return db.transaction(async (tx) => {
        const s = await tx.query<{
          org_id: string;
          domain: string;
          status: string;
          plan: string | null;
        }>(
          `select s.org_id::text as org_id, s.domain, s.status::text as status, e.plan::text as plan
             from public.sites s left join public.entitlements e on e.org_id = s.org_id where s.id = $1::uuid`,
          [siteId],
        );
        const site = s.rows[0];
        if (!site || site.status !== 'verified') return { started: false };
        // Starter syncs the sitemap hourly, other plans every 15 minutes (D8).
        const minutes =
          site.plan === 'starter'
            ? ENGINE.SITEMAP_INTERVAL_STARTER_MIN
            : ENGINE.SITEMAP_INTERVAL_MIN;
        await tx.query(
          `insert into public.checks (site_id, org_id, kind, interval_seconds, priority, next_due_at)
           values ($1::uuid, $2::uuid, 'prs', $3::int, $4::smallint, now())
           on conflict (site_id, kind) where resource_id is null
           do update set enabled = true, next_due_at = least(public.checks.next_due_at, now())`,
          [siteId, site.org_id, minutes * 60, PRIORITY.P0],
        );
        const day = now().toISOString().slice(0, 10);
        await tx.query(
          `insert into public.jobs (org_id, site_id, kind, host, priority, dedupe_key, payload)
           values ($1::uuid, $2::uuid, 'discovery', $3, $4, $5, '{"page":1,"resource":"products"}'::jsonb)
           on conflict (dedupe_key) do nothing`,
          [site.org_id, siteId, site.domain, PRIORITY.P1, `discovery:${siteId}:${day}:1`],
        );
        return { started: true };
      });
    },

    async getProgress(siteId) {
      if (!(await ok(siteId))) return emptyProgress();
      const site = await db.query<{ created_at: Date | null }>(
        `select created_at from public.checks where site_id = $1::uuid and kind = 'prs' and resource_id is null`,
        [siteId],
      );
      const started = site.rows[0]?.created_at;
      if (!started) return emptyProgress();
      const per = await db.query<{ kind: string; total: number; ran: number }>(
        `select kind::text as kind, count(*)::int as total, count(last_run_at)::int as ran
           from public.checks where site_id = $1::uuid and enabled group by kind`,
        [siteId],
      );
      const issues = await db.query<{ n: number }>(
        `select count(*)::int as n from public.issues where site_id = $1::uuid and status in ('new','open','acknowledged')`,
        [siteId],
      );
      const q = await db.query<{ queued: number; running: number }>(
        `select count(*) filter (where status = 'queued')::int as queued,
                count(*) filter (where status = 'running')::int as running
           from public.jobs where site_id = $1::uuid`,
        [siteId],
      );
      const rec = await db.query<{
        kind: string;
        path: string | null;
        outcome: string;
        ago: number;
      }>(
        `select c.kind::text as kind, r.url_path as path, coalesce(c.last_outcome, 'ok') as outcome,
                greatest(0, extract(epoch from (now() - c.last_run_at)))::int as ago
           from public.checks c left join public.resources r on r.id = c.resource_id
          where c.site_id = $1::uuid and c.last_run_at is not null
          order by c.last_run_at desc limit 8`,
        [siteId],
      );
      const recent = rec.rows.map((r) => ({
        kind: r.kind,
        path: r.path ?? '/sitemap',
        outcome: r.outcome,
        agoS: r.ago,
      }));
      const byKind = new Map(per.rows.map((r) => [r.kind, r]));
      const prsDone = (byKind.get('prs')?.ran ?? 0) > 0;
      const stages: ScanStage[] = STAGES.map((st) => {
        const rows = st.kinds.map((k) => byKind.get(k)).filter((r) => r !== undefined);
        const total = rows.reduce((a, r) => a + r.total, 0);
        const ran = rows.reduce((a, r) => a + r.ran, 0);
        if (st.key !== 'discover' && !prsDone)
          return { key: st.key, label: st.label, status: 'pending', count: 0, total };
        if (total > 0 && ran >= total)
          return { key: st.key, label: st.label, status: 'done', count: ran, total };
        if (total === 0 && st.key !== 'discover' && prsDone)
          return { key: st.key, label: st.label, status: 'done', count: 0, total: 0 };
        return {
          key: st.key,
          label: st.label,
          status: ran > 0 || st.key === 'discover' ? 'running' : 'pending',
          count: ran,
          total,
        };
      });
      const elapsed = Math.max(
        0,
        Math.floor((now().getTime() - new Date(started).getTime()) / 1000),
      );
      const done = stages.every((s) => s.status === 'done');
      return {
        state: done ? 'done' : 'running',
        elapsedSeconds: elapsed,
        stages,
        slow: !done && elapsed > SLOW_SCAN_S,
        issuesFound: issues.rows[0]?.n ?? 0,
        queued: q.rows[0]?.queued ?? 0,
        running: q.rows[0]?.running ?? 0,
        lastActivityAgoS: recent[0]?.agoS ?? null,
        recent,
      };
    },

    async runScanNow(siteId) {
      if (!(await ok(siteId))) return { started: false };
      const site = await db.query<{ status: string }>(
        `select status::text as status from public.sites where id = $1::uuid`,
        [siteId],
      );
      if (site.rows[0]?.status !== 'verified') return { started: false };
      if (!(await allowScanNow(siteId))) return { started: false, reason: 'cooldown' };
      await db.query(
        `update public.checks set next_due_at = now() where site_id = $1::uuid and enabled`,
        [siteId],
      );
      return { started: true };
    },
  };
}
