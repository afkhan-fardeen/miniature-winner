/**
 * Supabase-backed repository over the user-scoped client (RLS is the authorisation layer).
 * Wired: org, sites, issues (list, detail, status changes), watchlist toggle, verification token.
 * Not yet wired (engine/billing/notifications own the data): overview aggregates, resources history,
 * billing and preferences. Those throw NotWiredError and render the error state with a retry.
 */
import { createUserClient, userDb, type IssueRow, type SiteRow, type UserClient } from '@/lib/db';
import { ensureOrg } from '@/lib/auth/org';
import type {
  ActionResult,
  AddSiteResult,
  CheckCode,
  IssueAction,
  IssueFilters,
  IssuePage,
  IssueView,
  Org,
  Repository,
  SiteView,
} from './types';
import { normaliseSiteHost } from '@/lib/security';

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
      return (await userDb.listSites(db)).map(siteView);
    },
    async getSite(id) {
      const { data } = await db
        .from('sites')
        .select('*')
        .eq('id', id)
        .neq('status', 'deleted')
        .maybeSingle();
      return data ? siteView(data) : null;
    },
    async addSite(domain): Promise<AddSiteResult> {
      const n = normaliseSiteHost(domain);
      if (!n.ok)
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
    async deleteSite() {
      throw new NotWiredError('Site deletion');
    },
    async getOverview() {
      throw new NotWiredError('Overview');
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
    async listResources() {
      throw new NotWiredError('Resources');
    },
    async getResource() {
      throw new NotWiredError('Resource history');
    },
    async setWatchlisted(_siteId, resourceId, on) {
      const r = await userDb.setWatchlisted(db, resourceId, on);
      return { ok: Boolean(r) };
    },
    async listWatchlistCandidates() {
      throw new NotWiredError('Watchlist candidates');
    },
    async saveWatchlist() {
      throw new NotWiredError('Watchlist');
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
    async markVerified() {
      throw new NotWiredError('Verification completion (engine: complete_site_verification)');
    },
    async getBilling() {
      throw new NotWiredError('Billing');
    },
    async getPrefs() {
      throw new NotWiredError('Notification preferences');
    },
    async savePrefs() {
      throw new NotWiredError('Notification preferences');
    },
  };
}
