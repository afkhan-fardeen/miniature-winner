/**
 * Supabase-backed repository over the user-scoped client (RLS is the authorisation layer).
 * Wired: org, sites (incl. soft delete), issues, overview aggregates, resources and history, watchlist,
 * billing (entitlements + subscriptions) and notification preferences.
 * markVerified completes verification through the engine-only complete_site_verification function.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createUserClient,
  getEnginePool,
  userDb,
  type IssueRow,
  type SiteRow,
  type UserClient,
} from '@/lib/db';
import { ensureOrg } from '@/lib/auth/org';
import type {
  ActionResult,
  AddSiteResult,
  CheckCode,
  IssueAction,
  IssueFilters,
  IssuePage,
  IssueView,
  NotificationPrefs,
  Org,
  OverviewView,
  PlanTier,
  Repository,
  ResourceView,
  SiteView,
} from './types';
import { PLANS } from './plans';
import { isSiteHostForbidden, normaliseSiteHost } from '@/lib/security';

export class NotWiredError extends Error {
  constructor(what: string) {
    super(`${what} is not wired to the data layer yet`);
    this.name = 'NotWiredError';
  }
}

const KIND: Record<IssueRow['issue_type'], CheckCode> = {
  url_broken: 'URL',
  image_missing: 'IMG',
  product_missing: 'PRS',
  redirect_changed: 'RDR',
  redirect_loop: 'RDR',
  seo_changed: 'SEO',
};

const PAGE_SIZE = 50;

/** Tables the typed Database map does not list (still RLS-protected, member-readable). */
type Loose = SupabaseClient;
const loose = (db: UserClient) => db as unknown as Loose;

const ACTIVE = ['new', 'open', 'acknowledged'];
const WATCHLIST_CAP: Record<PlanTier, number> = { starter: 25, growth: 100, scale: 250 };
const CHECK_CODES: Record<CheckCode, string> = {
  URL: 'url',
  IMG: 'img',
  PRS: 'prs',
  RDR: 'rdr',
  SEO: 'seo',
};

async function count(q: PromiseLike<{ count: number | null }>): Promise<number> {
  return (await q).count ?? 0;
}

/** Fills the per-site counters the list and overview screens show. */
async function hydrate(db: UserClient, s: SiteView): Promise<SiteView> {
  const lo = loose(db);
  const [urls, open, crit, watch, last] = await Promise.all([
    count(
      lo
        .from('resources')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', s.id)
        .eq('monitored', true)
        .neq('state', 'excluded'),
    ),
    count(
      lo
        .from('issues')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', s.id)
        .in('status', ACTIVE),
    ),
    count(
      lo
        .from('issues')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', s.id)
        .in('status', ACTIVE)
        .eq('severity', 'critical'),
    ),
    count(
      lo
        .from('resources')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', s.id)
        .eq('is_watchlisted', true),
    ),
    lo
      .from('checks')
      .select('last_run_at,next_due_at')
      .eq('site_id', s.id)
      .not('last_run_at', 'is', null)
      .order('last_run_at', { ascending: false })
      .limit(1)
      .then((r) => (r.data?.[0] ?? null) as { last_run_at: string; next_due_at: string } | null),
  ]);
  return {
    ...s,
    urlsMonitored: urls,
    openIssues: open,
    criticalIssues: crit,
    watchlistCount: watch,
    lastScanAt: last?.last_run_at ?? null,
    nextScanAt: last && s.status === 'verified' ? last.next_due_at : null,
  };
}

interface SnapRow {
  captured_at: string;
  title: string | null;
  meta_description: string | null;
  content_hash: string;
}

function resourceView(
  r: {
    id: string;
    site_id: string;
    url_path: string;
    kind: ResourceView['type'];
    state: ResourceView['state'];
    is_watchlisted: boolean;
  },
  chk?: { last_http_status: number | null; last_run_at: string | null },
): ResourceView {
  return {
    id: r.id,
    siteId: r.site_id,
    path: r.url_path,
    type: r.kind,
    state: r.state,
    isWatchlisted: r.is_watchlisted,
    lastStatus: chk?.last_http_status ?? null,
    lastCheckedAt: chk?.last_run_at ?? null,
    statusHistory: [],
    snapshots: [],
  };
}

async function listResourceViews(
  db: UserClient,
  siteId: string,
  opts: { q?: string; limit: number; watchFirst?: boolean },
): Promise<ResourceView[]> {
  const lo = loose(db);
  let q = lo
    .from('resources')
    .select('id,site_id,url_path,kind,state,is_watchlisted')
    .eq('site_id', siteId);
  if (opts.q) q = q.ilike('url_path', `%${opts.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  if (opts.watchFirst) q = q.order('is_watchlisted', { ascending: false });
  const { data, error } = await q.order('url_path').limit(opts.limit);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Parameters<typeof resourceView>[0][];
  const ids = rows.map((r) => r.id);
  const checks = new Map<string, { last_http_status: number | null; last_run_at: string | null }>();
  if (ids.length) {
    const { data: cs } = await lo
      .from('checks')
      .select('resource_id,last_http_status,last_run_at')
      .eq('kind', 'url')
      .in('resource_id', ids);
    for (const c of (cs ?? []) as {
      resource_id: string;
      last_http_status: number | null;
      last_run_at: string | null;
    }[])
      checks.set(c.resource_id, c);
  }
  return rows.map((r) => resourceView(r, checks.get(r.id)));
}

function siteView(s: SiteRow): SiteView {
  return {
    id: s.id,
    domain: s.domain,
    status:
      s.status === 'verified'
        ? 'verified'
        : s.status === 'paused'
          ? 'paused'
          : 'pending_verification',
    verifiedAt: s.verified_at,
    urlsMonitored: 0,
    openIssues: 0,
    criticalIssues: 0,
    lastScanAt: null,
    nextScanAt: null,
    watchlistCount: 0,
  };
}

function evidenceList(e: unknown): { label: string; value: string }[] {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return [];
  return Object.entries(e as Record<string, unknown>)
    .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
    .slice(0, 12)
    .map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: String(v).slice(0, 300) }));
}

async function toIssueViews(db: UserClient, rows: IssueRow[]): Promise<IssueView[]> {
  const ids = [...new Set(rows.map((r) => r.resource_id).filter((x): x is string => !!x))];
  const res = new Map<
    string,
    { url_path: string; kind: 'product' | 'collection' | 'page'; is_watchlisted: boolean }
  >();
  if (ids.length) {
    const { data } = await db
      .from('resources')
      .select('id,url_path,kind,is_watchlisted')
      .in('id', ids);
    for (const r of data ?? []) res.set(r.id, r);
  }
  return rows.map((r) => {
    const rr = r.resource_id ? res.get(r.resource_id) : undefined;
    const ev = (r.evidence ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      siteId: r.site_id,
      kind: KIND[r.issue_type],
      severity: r.severity,
      status: r.status,
      reopened: r.reopened_count > 0,
      title: r.title,
      resourceId: r.resource_id,
      resourcePath: rr?.url_path ?? '',
      resourceType: rr?.kind ?? 'page',
      firstDetectedAt: r.first_detected_at,
      lastDetectedAt: r.last_detected_at,
      why: typeof ev.why === 'string' ? ev.why : '',
      suggestion: typeof ev.suggestion === 'string' ? ev.suggestion : '',
      evidence: evidenceList(ev),
      ...(typeof ev.before === 'string' ? { before: ev.before } : {}),
      ...(typeof ev.after === 'string' ? { after: ev.after } : {}),
      attempts: [],
      history: [],
      ignoredUntil: r.ignored_until,
      isWatchlisted: rr?.is_watchlisted ?? false,
    };
  });
}

interface PrefsRow {
  id: string;
  critical: boolean;
  warning: boolean;
  info: boolean;
  daily_summary: boolean;
  weekly_summary: boolean;
  extra_recipients: string[];
}

/** The org-wide default row (site_id and user_id null). */
async function orgPrefs(db: UserClient, orgId: string): Promise<PrefsRow | null> {
  const { data, error } = await loose(db)
    .from('notification_prefs')
    .select('id,critical,warning,info,daily_summary,weekly_summary,extra_recipients')
    .eq('org_id', orgId)
    .is('site_id', null)
    .is('user_id', null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as PrefsRow | null;
}

async function billingPlan(db: UserClient): Promise<PlanTier | null> {
  const { data } = await db.from('entitlements').select('plan').maybeSingle();
  return (data?.plan as PlanTier | undefined) ?? null;
}

export function createSupabaseRepository(accessToken: string, email: string): Repository {
  const db = createUserClient({ accessToken });
  let org: Promise<Org> | undefined;
  const getOrg = () =>
    (org ??= ensureOrg(accessToken, email).then((o) => ({
      id: o.orgId,
      name: o.orgName,
      role: o.role,
    })));

  return {
    getOrg,
    async listSites() {
      return Promise.all((await userDb.listSites(db)).map((x) => hydrate(db, siteView(x))));
    },
    async getSite(id) {
      const { data } = await db
        .from('sites')
        .select('*')
        .eq('id', id)
        .neq('status', 'deleted')
        .maybeSingle();
      return data ? hydrate(db, siteView(data)) : null;
    },
    async addSite(domain): Promise<AddSiteResult> {
      const n = normaliseSiteHost(domain);
      if (!n.ok)
        return { ok: false, error: 'invalid', message: "That doesn't look like a store domain." };
      if (isSiteHostForbidden(n.host))
        return { ok: false, error: 'invalid', message: "That doesn't look like a store domain." };
      const o = await getOrg();
      try {
        const site = await userDb.addSite(db, o.id, n.host);
        return { ok: true, site: siteView(site), shopifySignals: true };
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === '23505')
          return { ok: false, error: 'duplicate', message: 'You already monitor this domain.' };
        if (code === 'P0001' || code === '42501')
          return { ok: false, error: 'limit', message: 'Your plan limit has been reached.' };
        throw e;
      }
    },
    async deleteSite(siteId) {
      // Soft delete: admin+ may set status (guard trigger stamps deleted_at); the engine purges after 30 days.
      const { data, error } = await db
        .from('sites')
        .update({ status: 'deleted' })
        .eq('id', siteId)
        .select('id')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return Boolean(data);
    },
    async getOverview(siteId): Promise<OverviewView | null> {
      const lo = loose(db);
      const { data: siteRow } = await db
        .from('sites')
        .select('*')
        .eq('id', siteId)
        .neq('status', 'deleted')
        .maybeSingle();
      if (!siteRow) return null;
      const since7 = new Date(Date.now() - 7 * 86400000);
      const [site, act, resolved7d, recent, stats, monitors] = await Promise.all([
        hydrate(db, siteView(siteRow)),
        lo.from('issues').select('severity').eq('site_id', siteId).in('status', ACTIVE),
        count(
          lo
            .from('issues')
            .select('id', { count: 'exact', head: true })
            .eq('site_id', siteId)
            .eq('status', 'resolved')
            .gte('resolved_at', since7.toISOString()),
        ),
        lo
          .from('issues')
          .select('id,title,resource_id,last_detected_at')
          .eq('site_id', siteId)
          .order('last_detected_at', { ascending: false })
          .limit(10),
        lo
          .from('check_daily_stats')
          .select('day,runs,failures')
          .eq('site_id', siteId)
          .gte('day', since7.toISOString().slice(0, 10)),
        Promise.all(
          (Object.keys(CHECK_CODES) as CheckCode[]).map(async (code) => {
            const kind = CHECK_CODES[code];
            const [{ data: latest }, errors] = await Promise.all([
              lo
                .from('checks')
                .select('last_run_at,last_outcome,enabled')
                .eq('site_id', siteId)
                .eq('kind', kind)
                .order('last_run_at', { ascending: false, nullsFirst: false })
                .limit(1),
              count(
                lo
                  .from('checks')
                  .select('id', { count: 'exact', head: true })
                  .eq('site_id', siteId)
                  .eq('kind', kind)
                  .eq('last_outcome', 'error'),
              ),
            ]);
            const l = (latest?.[0] ?? null) as {
              last_run_at: string | null;
              enabled: boolean;
            } | null;
            const status: OverviewView['monitors'][number]['status'] =
              siteRow.status === 'paused' || (l && !l.enabled)
                ? 'paused'
                : !l || !l.last_run_at
                  ? 'scanning'
                  : errors > 0
                    ? 'attention'
                    : 'active';
            return {
              code,
              status,
              ...(status === 'attention' ? { note: 'Some checks could not complete' } : {}),
            };
          }),
        ),
      ]);
      const sev = (act.data ?? []) as { severity: string }[];
      const crit = sev.filter((x) => x.severity === 'critical').length;
      const warn = sev.filter((x) => x.severity === 'warning').length;
      const deductions = [
        { label: `${crit} critical issue${crit === 1 ? '' : 's'}`, points: crit * 10 },
        { label: `${warn} warning${warn === 1 ? '' : 's'}`, points: Math.min(warn * 3, 20) },
      ].filter((d) => d.points > 0);
      const byDay = new Map<string, { checks: number; failures: number }>();
      for (const r of (stats.data ?? []) as { day: string; runs: number; failures: number }[]) {
        const d = byDay.get(r.day) ?? { checks: 0, failures: 0 };
        d.checks += r.runs;
        d.failures += r.failures;
        byDay.set(r.day, d);
      }
      const pathById = new Map<string, string>();
      const rids = [
        ...new Set(
          ((recent.data ?? []) as { resource_id: string | null }[])
            .map((x) => x.resource_id)
            .filter((x): x is string => !!x),
        ),
      ];
      if (rids.length) {
        const { data: rs } = await lo.from('resources').select('id,url_path').in('id', rids);
        for (const r of (rs ?? []) as { id: string; url_path: string }[])
          pathById.set(r.id, r.url_path);
      }
      return {
        site,
        health: {
          score: Math.max(0, 100 - deductions.reduce((a, d) => a + d.points, 0)),
          delta: 0, // no score history is stored in v1
          deductions,
        },
        counts: { active: sev.length, critical: crit, warning: warn, resolved7d },
        monitors,
        activity: (
          (recent.data ?? []) as {
            id: string;
            title: string;
            resource_id: string | null;
            last_detected_at: string;
          }[]
        ).map((i) => ({
          id: i.id,
          at: i.last_detected_at,
          text:
            i.resource_id && pathById.get(i.resource_id)
              ? `${i.title}: ${pathById.get(i.resource_id)}`
              : i.title,
          issueId: i.id,
        })),
        checks7d: Array.from({ length: 7 }, (_, d) => {
          const day = new Date(Date.now() - (6 - d) * 86400000).toISOString().slice(0, 10);
          return { day, ...(byDay.get(day) ?? { checks: 0, failures: 0 }) };
        }),
      };
    },
    async listIssues(siteId, f: IssueFilters): Promise<IssuePage> {
      const status = f.status ?? 'active';
      let q = db.from('issues').select('*', { count: 'exact' }).eq('site_id', siteId);
      if (status === 'active') q = q.in('status', ['new', 'open', 'acknowledged']);
      else if (status !== 'all') q = q.eq('status', status);
      if (f.severity) q = q.eq('severity', f.severity);
      const page = Math.max(1, f.page);
      const { data, count, error } = await q
        .order('last_detected_at', { ascending: false })
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      let rows = await toIssueViews(db, data ?? []);
      if (f.kind) rows = rows.filter((r) => r.kind === f.kind);
      if (f.q) rows = rows.filter((r) => r.resourcePath.includes(f.q!.toLowerCase()));
      const rank = { critical: 0, warning: 1, info: 2 } as const;
      rows.sort((a, b) => rank[a.severity] - rank[b.severity]);
      return { rows, total: count ?? rows.length, page, pageSize: PAGE_SIZE };
    },
    async countOpenIssues(siteId) {
      const { count } = await db
        .from('issues')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', siteId)
        .in('status', ['new', 'open', 'acknowledged']);
      return count ?? 0;
    },
    async getIssue(siteId, issueId) {
      const { data } = await db
        .from('issues')
        .select('*')
        .eq('id', issueId)
        .eq('site_id', siteId)
        .maybeSingle();
      if (!data) return null;
      return (await toIssueViews(db, [data]))[0] ?? null;
    },
    async applyIssueAction(_siteId, ids, action: IssueAction): Promise<ActionResult> {
      const status =
        action.type === 'acknowledge'
          ? 'acknowledged'
          : action.type === 'resolve' || action.type === 'expected'
            ? 'resolved'
            : action.type === 'reopen'
              ? 'open'
              : 'ignored';
      const until =
        action.type === 'ignore' && action.duration !== 'forever'
          ? new Date(
              Date.now() + { '24h': 1, '7d': 7, '30d': 30 }[action.duration] * 86400000,
            ).toISOString()
          : undefined;
      let updated = 0;
      let failed = 0;
      for (const id of ids) {
        const r = await userDb.setIssueStatus(db, id, status, until).catch(() => null);
        if (r) updated++;
        else failed++;
      }
      return { updated, failed };
    },
    async listResources(siteId, q) {
      return listResourceViews(db, siteId, { q, limit: 200 });
    },
    async getResource(siteId, resourceId) {
      const lo = loose(db);
      const { data } = await lo
        .from('resources')
        .select('id,site_id,url_path,kind,state,is_watchlisted')
        .eq('id', resourceId)
        .eq('site_id', siteId)
        .maybeSingle();
      if (!data) return null;
      const [chk, hist, snaps] = await Promise.all([
        lo
          .from('checks')
          .select('last_http_status,last_run_at')
          .eq('resource_id', resourceId)
          .eq('kind', 'url')
          .maybeSingle(),
        lo
          .from('check_results')
          .select('checked_at,http_status,response_ms')
          .eq('resource_id', resourceId)
          .not('http_status', 'is', null)
          .order('checked_at', { ascending: false })
          .limit(50),
        lo
          .from('seo_snapshots')
          .select('captured_at,title,meta_description,content_hash')
          .eq('resource_id', resourceId)
          .order('captured_at', { ascending: false })
          .limit(10),
      ]);
      const view = resourceView(
        data as Parameters<typeof resourceView>[0],
        (chk.data ?? undefined) as never,
      );
      const sn = (snaps.data ?? []) as SnapRow[];
      return {
        ...view,
        statusHistory: (
          (hist.data ?? []) as {
            checked_at: string;
            http_status: number;
            response_ms: number | null;
          }[]
        )
          .map((h) => ({ at: h.checked_at, status: h.http_status, ms: h.response_ms ?? 0 }))
          .reverse(),
        snapshots: sn.map((x, i) => ({
          at: x.captured_at,
          title: x.title ?? '',
          description: x.meta_description ?? '',
          changed: sn[i + 1] ? sn[i + 1]!.content_hash !== x.content_hash : false,
        })),
      };
    },
    async setWatchlisted(_siteId, resourceId, on) {
      const r = await userDb.setWatchlisted(db, resourceId, on);
      return { ok: Boolean(r) };
    },
    async listWatchlistCandidates(siteId) {
      return (await listResourceViews(db, siteId, { limit: 500, watchFirst: true }))
        .filter((r) => r.state !== 'excluded')
        .map((r) => ({
          resourceId: r.id,
          path: r.path,
          type: r.type,
          isWatchlisted: r.isWatchlisted,
        }));
    },
    async saveWatchlist(siteId, resourceIds) {
      const cap = WATCHLIST_CAP[(await billingPlan(db)) ?? 'starter'];
      if (resourceIds.length > cap) return { ok: false, reason: 'limit' as const };
      const lo = loose(db);
      const { data: cur, error } = await lo
        .from('resources')
        .select('id')
        .eq('site_id', siteId)
        .eq('is_watchlisted', true);
      if (error) throw new Error(error.message);
      const have = new Set(((cur ?? []) as { id: string }[]).map((r) => r.id));
      const want = new Set(resourceIds);
      for (const id of have) if (!want.has(id)) await userDb.setWatchlisted(db, id, false);
      for (const id of want) if (!have.has(id)) await userDb.setWatchlisted(db, id, true);
      return { ok: true };
    },
    async getVerification(siteId) {
      const { data: site } = await db.from('sites').select('domain').eq('id', siteId).maybeSingle();
      if (!site) return null;
      // Reuse the pending token so repeated checks do not expire it. site_verifications is not in the typed
      // Database map (token visible to admins only), so the read is loosely typed and falls back to issuing one.
      type Loose = {
        from(t: string): {
          select(c: string): {
            eq(
              c: string,
              v: string,
            ): {
              eq(
                c: string,
                v: string,
              ): {
                gt(
                  c: string,
                  v: string,
                ): {
                  order(
                    c: string,
                    o: { ascending: boolean },
                  ): {
                    limit(
                      n: number,
                    ): PromiseLike<{ data: { token: string; created_at: string }[] | null }>;
                  };
                };
              };
            };
          };
        };
      };
      const existing = await (db as unknown as Loose)
        .from('site_verifications')
        .select('token, created_at')
        .eq('site_id', siteId)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .then(
          (r) => r.data?.[0],
          () => undefined,
        );
      if (existing)
        return {
          host: site.domain,
          token: existing.token,
          createdAt: new Date(existing.created_at).getTime(),
        };
      const v = await userDb.startVerification(db, siteId, 'dns_txt');
      return { host: site.domain, token: v.token, createdAt: Date.now() };
    },
    async markVerified(siteId) {
      // The caller already proved ownership (DNS or meta). RLS limits this lookup to the caller's own org.
      const { data } = await loose(db)
        .from('site_verifications')
        .select('id')
        .eq('site_id', siteId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);
      const id = (data as { id: string }[] | null)?.[0]?.id;
      if (!id) throw new Error('no_pending_verification');
      const r = await getEnginePool().query<{ ok: boolean }>(
        'select public.complete_site_verification($1::uuid) as ok',
        [id],
      );
      if (!r.rows[0]?.ok) throw new Error('verification_not_completed');
    },
    async getBilling() {
      const lo = loose(db);
      const { data: ent } = await db.from('entitlements').select('*').maybeSingle();
      const tier = (ent?.plan ?? 'starter') as PlanTier;
      const [sub, sites, urls] = await Promise.all([
        lo
          .from('subscriptions')
          .select('status,current_period_end,created_at')
          .order('created_at', { ascending: false })
          .limit(1)
          .then(
            (r) =>
              (r.data?.[0] ?? null) as { status: string; current_period_end: string | null } | null,
          ),
        count(
          lo.from('sites').select('id', { count: 'exact', head: true }).neq('status', 'deleted'),
        ),
        count(
          lo
            .from('resources')
            .select('id', { count: 'exact', head: true })
            .eq('monitored', true)
            .neq('state', 'excluded'),
        ),
      ]);
      const trialing = ent?.state === 'trialing';
      return {
        plan: PLANS[tier],
        state: ent?.state ?? 'trialing',
        ...(trialing && sub?.current_period_end
          ? {
              trialDaysLeft: Math.max(
                0,
                Math.ceil((Date.parse(sub.current_period_end) - Date.now()) / 86400000),
              ),
            }
          : {}),
        renewsAt: sub?.current_period_end ?? null,
        sitesUsed: sites,
        urlsUsed: urls,
        // A subscription row exists but the entitlement has not caught up yet.
        confirmingPayment: Boolean(sub && !ent),
      };
    },
    async getPrefs() {
      const o = await getOrg();
      const row = await orgPrefs(db, o.id);
      return row
        ? {
            critical: row.critical,
            warning: row.warning,
            info: row.info,
            daily: row.daily_summary,
            weekly: row.weekly_summary,
            recipients: row.extra_recipients,
          }
        : {
            critical: true,
            warning: true,
            info: false,
            daily: true,
            weekly: false,
            recipients: [],
          };
    },
    async savePrefs(p: NotificationPrefs) {
      const o = await getOrg();
      const lo = loose(db);
      const values = {
        critical: p.critical,
        warning: p.warning,
        info: p.info,
        daily_summary: p.daily,
        weekly_summary: p.weekly,
        extra_recipients: p.recipients.slice(0, 10),
      };
      const existing = await orgPrefs(db, o.id);
      const r = existing
        ? await lo.from('notification_prefs').update(values).eq('id', existing.id)
        : await lo.from('notification_prefs').insert({ org_id: o.id, ...values });
      if (r.error) throw new Error(r.error.message);
    },
  };
}
