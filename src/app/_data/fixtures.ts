/**
 * In-memory fixture repository and ports. Used when KLYROO_UI_FIXTURES=1 (local dev, Playwright smoke, unit tests).
 * State lives on globalThis so separate route bundles share it. Never used on Vercel production.
 */
import { normaliseSiteHost } from '@/lib/security';
import type { FetchResult } from '@/lib/fetcher';
import {
  createVerificationService,
  type ScanService,
  type TestEmailSender,
  type CheckoutLinks,
  type VerificationService,
} from './ports';
import type {
  ActionResult,
  AddSiteResult,
  BillingView,
  CheckCode,
  IssueAction,
  IssueFilters,
  IssuePage,
  IssueView,
  NotificationPrefs,
  OverviewView,
  PlanTier,
  Repository,
  ResourceView,
  ScanProgress,
  SiteView,
  WatchlistCandidate,
} from './types';

import { PLANS } from './plans';
export { PLANS };

const MIN = 60_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

interface SiteRec extends SiteView {
  token: string;
  tokenCreatedAt: number;
  scanStartedAt: number | null;
  lastScanRequestAt: number | null;
}
interface Store {
  plan: PlanTier;
  sites: SiteRec[];
  issues: IssueView[];
  resources: ResourceView[];
  prefs: NotificationPrefs;
}

function seedResources(siteId: string): ResourceView[] {
  const out: ResourceView[] = [];
  const add = (type: ResourceView['type'], path: string, watch = false, status = 200) =>
    out.push({
      id: `${siteId}-r${out.length + 1}`,
      siteId,
      path,
      type,
      state: status === 404 ? 'missing' : 'active',
      isWatchlisted: watch,
      lastStatus: status,
      lastCheckedAt: iso(4 * MIN),
      statusHistory: Array.from({ length: 8 }, (_, i) => ({
        at: iso((8 - i) * 60 * MIN),
        status: status === 404 && i > 5 ? 404 : 200,
        ms: 180 + ((i * 37) % 90),
      })),
      snapshots: [
        {
          at: iso(2 * 24 * 60 * MIN),
          title: 'Previous title',
          description: 'Previous description',
          changed: false,
        },
        {
          at: iso(60 * MIN),
          title: 'Current title',
          description: 'Current description',
          changed: true,
        },
      ],
    });
  add('product', '/products/black-leggings', true, 404);
  add('product', '/products/linen-shirt', true);
  add('product', '/products/trail-jacket', true);
  for (let i = 1; i <= 17; i++) add('product', `/products/sample-product-${i}`);
  add('collection', '/collections/sale');
  add('collection', '/collections/new-arrivals');
  add('collection', '/collections/all');
  add('page', '/pages/about');
  add('page', '/pages/shipping');
  return out;
}

function seedIssues(siteId: string, rs: ResourceView[]): IssueView[] {
  const r = (path: string) => rs.find((x) => x.path === path)!;
  const base = (
    n: number,
    kind: CheckCode,
    severity: IssueView['severity'],
    status: IssueView['status'],
    title: string,
    path: string,
    extra: Partial<IssueView> = {},
  ): IssueView => {
    const res = r(path);
    return {
      id: `${siteId}-i${n}`,
      siteId,
      kind,
      severity,
      status,
      reopened: false,
      title,
      resourceId: res.id,
      resourcePath: path,
      resourceType: res.type,
      firstDetectedAt: iso((n * 47 + 30) * MIN),
      lastDetectedAt: iso(n * 3 * MIN),
      why: 'Customers who land on this URL cannot buy or browse.',
      suggestion: 'Check whether the product handle changed or the product was unpublished.',
      evidence: [
        { label: 'Request', value: `GET ${path}` },
        { label: 'Final status', value: '404' },
        { label: 'Response time', value: '212 ms' },
      ],
      attempts: attemptsFor(kind, n, extra),
      history: [{ at: iso((n * 47 + 30) * MIN), text: 'Detected and confirmed' }],
      isWatchlisted: res.isWatchlisted,
      ...extra,
    };
  };
  // Attempt wording must match the check kind (a title change is not a 404).
  const attemptsFor = (
    kind: CheckCode,
    n: number,
    e: Partial<IssueView>,
  ): IssueView['attempts'] => {
    const first = iso((n * 3 + 6) * MIN);
    const last = iso(n * 3 * MIN);
    const lines: Record<CheckCode, [string, string]> = {
      URL: ['Returned 500', 'Returned 500 (confirmed after retry)'],
      IMG: ['Image returned 404', 'Image returned 404 (confirmed after retry)'],
      PRS: ['Page returned 404', 'Page returned 404 (confirmed after retry)'],
      RDR: ['Redirected to a new destination', 'Same new destination (confirmed after retry)'],
      SEO: [
        `${e.after ? 'Page loaded (200), content differs from baseline' : 'Page loaded (200)'}`,
        'Same content on recheck (confirmed)',
      ],
    };
    const [a, b] = lines[kind];
    return [
      { at: first, result: a },
      { at: last, result: b },
    ];
  };
  const list: IssueView[] = [
    base(1, 'PRS', 'critical', 'new', 'Watchlist product returns 404', '/products/black-leggings'),
    base(
      2,
      'PRS',
      'critical',
      'open',
      'Watchlist product disappeared from the sitemap',
      '/products/trail-jacket',
      {
        evidence: [
          { label: 'Last in sitemap', value: '3 hours ago' },
          { label: 'Final status', value: '200' },
        ],
        attempts: [
          { at: iso(24 * MIN), result: 'Not listed in sitemap (page still returns 200)' },
          { at: iso(6 * MIN), result: 'Still not listed in sitemap (confirmed after retry)' },
        ],
      },
    ),
    base(3, 'RDR', 'warning', 'open', 'Redirect destination changed', '/collections/sale', {
      before: '/collections/sale-2025',
      after: '/collections/all',
      why: 'Shoppers following old links now land on a different page.',
      suggestion: 'Confirm the new destination is intended, or mark it expected.',
      evidence: [
        { label: 'Redirect chain', value: '/collections/sale -> /collections/all' },
        { label: 'Final status', value: '200' },
      ],
    }),
    base(4, 'SEO', 'warning', 'open', 'Page title changed', '/products/linen-shirt', {
      before: 'Linen Shirt | Example Store',
      after: 'Linen Shirt - SALE | Example Store',
      why: 'Title changes can affect search listings and click-through.',
      suggestion: 'If the change was intended, mark it as expected.',
      evidence: [{ label: 'Field', value: 'title' }],
    }),
    base(
      5,
      'IMG',
      'warning',
      'open',
      'Secondary product image is missing',
      '/products/sample-product-3',
      {
        why: 'A broken image makes the product page look unfinished.',
        suggestion: 'Re-upload the image or remove it from the product.',
        evidence: [{ label: 'Image status', value: '404' }],
      },
    ),
    base(6, 'SEO', 'info', 'open', 'Meta description updated', '/pages/about', {
      before: 'About us',
      after: 'About Example Store and our story',
      why: 'Informational: metadata changed.',
      suggestion: 'No action needed unless unexpected.',
      evidence: [{ label: 'Field', value: 'meta description' }],
    }),
    base(
      7,
      'URL',
      'warning',
      'acknowledged',
      'Page returns 500 intermittently',
      '/pages/shipping',
      {
        evidence: [{ label: 'Final status', value: '500' }],
      },
    ),
  ];
  for (let i = 8; i <= 30; i++) {
    list.push(
      base(
        i,
        'IMG',
        'info',
        i % 5 === 0 ? 'resolved' : 'open',
        `Image is slow to load (sample ${i})`,
        `/products/sample-product-${(i % 17) + 1}`,
        {
          why: 'Slow images hurt page speed.',
          suggestion: 'Compress or resize the image.',
          evidence: [{ label: 'Response time', value: '2.4 s' }],
        },
      ),
    );
  }
  return list;
}

function seedSite(domain: string, verified: boolean): SiteRec {
  const id = `site-${domain.replace(/[^a-z0-9]/g, '-')}`;
  return {
    id,
    domain,
    status: verified ? 'verified' : 'pending_verification',
    verifiedAt: verified ? iso(10 * 24 * 60 * MIN) : null,
    urlsMonitored: verified ? 25 : 0,
    openIssues: 0,
    criticalIssues: 0,
    lastScanAt: verified ? iso(4 * MIN) : null,
    nextScanAt: verified ? new Date(Date.now() + 11 * MIN).toISOString() : null,
    watchlistCount: 0,
    token: 'fixture-token-' + id,
    tokenCreatedAt: Date.now(),
    scanStartedAt: null,
    lastScanRequestAt: null,
  };
}

function seedStore(email: string): Store {
  const fresh = /new/i.test(email.split('@')[0] ?? '');
  const store: Store = {
    plan: fresh ? 'starter' : 'growth',
    sites: [],
    issues: [],
    resources: [],
    prefs: {
      critical: true,
      warning: true,
      info: false,
      daily: true,
      weekly: false,
      recipients: [email],
    },
  };
  if (!fresh) {
    const s = seedSite('demo-store.example', true);
    store.sites.push(s);
    const rs = seedResources(s.id);
    store.resources.push(...rs);
    store.issues.push(...seedIssues(s.id, rs));
    recount(store);
  }
  return store;
}

function recount(store: Store) {
  for (const s of store.sites) {
    const act = store.issues.filter(
      (i) => i.siteId === s.id && ['new', 'open', 'acknowledged'].includes(i.status),
    );
    s.openIssues = act.length;
    s.criticalIssues = act.filter((i) => i.severity === 'critical').length;
    s.watchlistCount = store.resources.filter((r) => r.siteId === s.id && r.isWatchlisted).length;
  }
}

const g = globalThis as unknown as { __kwFixtures?: Map<string, Store> };
function storeFor(email: string): Store {
  g.__kwFixtures ??= new Map();
  let s = g.__kwFixtures.get(email);
  if (!s) {
    s = seedStore(email);
    g.__kwFixtures.set(email, s);
  }
  return s;
}

const PAGE_SIZE = 50;
const sevRank = { critical: 0, warning: 1, info: 2 } as const;

export function createFixtureRepository(email: string): Repository {
  const st = () => storeFor(email);
  const publicSite = ({
    token: _t,
    tokenCreatedAt: _c,
    scanStartedAt: _s,
    lastScanRequestAt: _l,
    ...rest
  }: SiteRec): SiteView => {
    void _t;
    void _c;
    void _s;
    void _l;
    return rest;
  };
  const siteRec = (id: string) => st().sites.find((s) => s.id === id);

  return {
    async getOrg() {
      return { id: 'fixture-org', name: 'Demo organisation', role: 'owner' };
    },
    async listSites() {
      recount(st());
      return st().sites.map(publicSite);
    },
    async getSite(id) {
      recount(st());
      const s = siteRec(id);
      return s ? publicSite(s) : null;
    },
    async addSite(domain): Promise<AddSiteResult> {
      const n = normaliseSiteHost(domain);
      if (!n.ok)
        return {
          ok: false,
          error: 'invalid',
          message: "That doesn't look like a store domain. Use a name like shop.example.com.",
        };
      const s = st();
      if (s.sites.some((x) => x.domain === n.host)) {
        return { ok: false, error: 'duplicate', message: 'You already monitor this domain.' };
      }
      if (s.sites.length >= PLANS[s.plan].maxSites) {
        return {
          ok: false,
          error: 'limit',
          message: `You're using ${s.sites.length} of ${PLANS[s.plan].maxSites} sites.`,
        };
      }
      const rec = seedSite(n.host, false);
      s.sites.push(rec);
      return { ok: true, site: publicSite(rec), shopifySignals: !n.host.includes('noshopify') };
    },
    async deleteSite(id) {
      const s = st();
      const before = s.sites.length;
      s.sites = s.sites.filter((x) => x.id !== id);
      s.issues = s.issues.filter((x) => x.siteId !== id);
      s.resources = s.resources.filter((x) => x.siteId !== id);
      return s.sites.length < before;
    },
    async getOverview(id): Promise<OverviewView | null> {
      recount(st());
      const rec = siteRec(id);
      if (!rec) return null;
      const issues = st().issues.filter((i) => i.siteId === id);
      const active = issues.filter((i) => ['new', 'open', 'acknowledged'].includes(i.status));
      const crit = active.filter((i) => i.severity === 'critical').length;
      const warn = active.filter((i) => i.severity === 'warning').length;
      const deductions = [
        { label: `${crit} critical issue${crit === 1 ? '' : 's'}`, points: crit * 10 },
        { label: `${warn} warning${warn === 1 ? '' : 's'}`, points: Math.min(warn * 3, 20) },
      ].filter((d) => d.points > 0);
      const score = Math.max(0, 100 - deductions.reduce((a, d) => a + d.points, 0));
      return {
        site: publicSite(rec),
        health: { score, delta: -6, deductions },
        counts: {
          active: active.length,
          critical: crit,
          warning: warn,
          resolved7d: issues.filter((i) => i.status === 'resolved').length,
        },
        monitors: [
          { code: 'URL', status: 'active' },
          { code: 'IMG', status: 'active' },
          { code: 'PRS', status: 'active' },
          { code: 'RDR', status: 'attention', note: 'Last check timed out' },
          { code: 'SEO', status: 'active' },
        ],
        activity: issues.slice(0, 10).map((i) => ({
          id: i.id,
          at: i.lastDetectedAt,
          text: `${i.title}: ${i.resourcePath}`,
          issueId: i.id,
        })),
        checks7d: Array.from({ length: 7 }, (_, d) => ({
          day: new Date(Date.now() - (6 - d) * 86400000).toISOString().slice(0, 10),
          checks: 900 + d * 12,
          failures: d === 6 ? 4 : d % 3,
        })),
      };
    },
    async listIssues(id, f: IssueFilters): Promise<IssuePage> {
      let rows = st().issues.filter((i) => i.siteId === id);
      const status = f.status ?? 'active';
      if (status === 'active')
        rows = rows.filter((i) => ['new', 'open', 'acknowledged'].includes(i.status));
      else if (status !== 'all') rows = rows.filter((i) => i.status === status);
      if (f.kind) rows = rows.filter((i) => i.kind === f.kind);
      if (f.severity) rows = rows.filter((i) => i.severity === f.severity);
      if (f.q) rows = rows.filter((i) => i.resourcePath.toLowerCase().includes(f.q!.toLowerCase()));
      rows = [...rows].sort(
        (a, b) =>
          sevRank[a.severity] - sevRank[b.severity] ||
          b.lastDetectedAt.localeCompare(a.lastDetectedAt),
      );
      const page = Math.max(1, f.page);
      return {
        rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
        total: rows.length,
        page,
        pageSize: PAGE_SIZE,
      };
    },
    async countOpenIssues(id) {
      return st().issues.filter(
        (i) => i.siteId === id && ['new', 'open', 'acknowledged'].includes(i.status),
      ).length;
    },
    async getIssue(id, issueId) {
      return st().issues.find((i) => i.siteId === id && i.id === issueId) ?? null;
    },
    async applyIssueAction(id, ids, action: IssueAction): Promise<ActionResult> {
      let updated = 0;
      let failed = 0;
      for (const issueId of ids) {
        const i = st().issues.find((x) => x.siteId === id && x.id === issueId);
        if (!i) {
          failed++;
          continue;
        }
        const now = new Date().toISOString();
        if (action.type === 'acknowledge') i.status = 'acknowledged';
        else if (action.type === 'resolve') i.status = 'resolved';
        else if (action.type === 'reopen') {
          i.status = 'open';
        } else if (action.type === 'ignore') {
          i.status = 'ignored';
          i.ignoredUntil =
            action.duration === 'forever'
              ? null
              : new Date(
                  Date.now() + { '24h': 1, '7d': 7, '30d': 30 }[action.duration] * 86400000,
                ).toISOString();
        } else if (action.type === 'expected') {
          i.status = 'resolved';
        }
        i.history.unshift({ at: now, text: `Status changed to ${i.status}` });
        updated++;
      }
      recount(st());
      return { updated, failed };
    },
    async listResources(id, q) {
      return st().resources.filter(
        (r) => r.siteId === id && (!q || r.path.includes(q.toLowerCase())),
      );
    },
    async getResource(id, rid) {
      return st().resources.find((r) => r.siteId === id && r.id === rid) ?? null;
    },
    async setWatchlisted(id, rid, on) {
      const s = st();
      const r = s.resources.find((x) => x.siteId === id && x.id === rid);
      if (!r) return { ok: false };
      const count = s.resources.filter((x) => x.siteId === id && x.isWatchlisted).length;
      if (on && !r.isWatchlisted && count >= 50) return { ok: false, reason: 'limit' };
      r.isWatchlisted = on;
      recount(s);
      return { ok: true };
    },
    async listWatchlistCandidates(id): Promise<WatchlistCandidate[]> {
      return st()
        .resources.filter((r) => r.siteId === id && r.type !== 'page')
        .map((r) => ({
          resourceId: r.id,
          path: r.path,
          type: r.type,
          isWatchlisted: r.isWatchlisted,
        }));
    },
    async saveWatchlist(id, ids) {
      if (ids.length > 50) return { ok: false, reason: 'limit' };
      const s = st();
      for (const r of s.resources.filter((x) => x.siteId === id))
        r.isWatchlisted = ids.includes(r.id);
      recount(s);
      return { ok: true };
    },
    async getVerification(id) {
      const s = siteRec(id);
      return s ? { host: s.domain, token: s.token, createdAt: s.tokenCreatedAt } : null;
    },
    async markVerified(id) {
      const s = siteRec(id);
      if (s) {
        s.status = 'verified';
        s.verifiedAt = new Date().toISOString();
      }
    },
    async getBilling(): Promise<BillingView> {
      const s = st();
      return {
        plan: PLANS[s.plan],
        state: 'active',
        renewsAt: new Date(Date.now() + 20 * 86400000).toISOString(),
        sitesUsed: s.sites.length,
        urlsUsed: s.sites.reduce((a, x) => a + x.urlsMonitored, 0),
        confirmingPayment: false,
      };
    },
    async getPrefs() {
      return st().prefs;
    },
    async savePrefs(p) {
      st().prefs = p;
    },
  };
}

// ---- ports ----------------------------------------------------------------------------------

const STAGES = [
  { key: 'discover', label: 'Discovering URLs', from: 0, to: 3, count: 25 },
  { key: 'pages', label: 'Checking pages', from: 3, to: 6, count: 25 },
  { key: 'images', label: 'Checking images', from: 6, to: 9, count: 48 },
  { key: 'seo', label: 'Capturing SEO baseline', from: 9, to: 12, count: 25 },
];

export function createFixtureScanService(email: string): ScanService {
  const rec = (id: string) => storeFor(email).sites.find((s) => s.id === id);
  return {
    async startFirstScan(id) {
      const s = rec(id);
      if (!s) return { started: false };
      s.scanStartedAt ??= Date.now();
      return { started: true };
    },
    async getProgress(id): Promise<ScanProgress> {
      const s = rec(id);
      if (!s?.scanStartedAt)
        return {
          state: 'not_started',
          elapsedSeconds: 0,
          stages: STAGES.map((x) => ({ key: x.key, label: x.label, status: 'pending', count: 0 })),
          slow: false,
          issuesFound: 0,
        };
      const el = (Date.now() - s.scanStartedAt) / 1000;
      const done = el >= 12;
      if (done) {
        s.status = 'verified';
        s.urlsMonitored = 25;
        s.lastScanAt = new Date().toISOString();
      }
      return {
        state: done ? 'done' : 'running',
        elapsedSeconds: Math.floor(el),
        stages: STAGES.map((x) => ({
          key: x.key,
          label: x.label,
          status: el >= x.to ? 'done' : el >= x.from ? 'running' : 'pending',
          count:
            el >= x.to
              ? x.count
              : el >= x.from
                ? Math.round(((el - x.from) / (x.to - x.from)) * x.count)
                : 0,
        })),
        queued: done ? 0 : 3,
        running: done ? 0 : 1,
        lastActivityAgoS: 1,
        recent: [
          { kind: 'URL', path: '/products/linen-shirt', outcome: 'ok', agoS: 1 },
          { kind: 'IMG', path: '/products/black-leggings', outcome: 'ok', agoS: 3 },
          { kind: 'URL', path: '/collections/sale', outcome: 'ok', agoS: 5 },
        ],
        slow: false,
        issuesFound: done ? 3 : Math.floor(el / 4),
      };
    },
    async runScanNow(id) {
      const s = rec(id);
      if (!s) return { started: false };
      if (s.lastScanRequestAt && Date.now() - s.lastScanRequestAt < 10 * MIN)
        return { started: false, reason: 'cooldown' };
      s.lastScanRequestAt = Date.now();
      return { started: true };
    },
  };
}

export function createFixtureVerification(email: string): VerificationService {
  const tokenFor = (host: string) =>
    storeFor(email).sites.find((s) => s.domain === host)?.token ?? '';
  const ok = (host: string): FetchResult => ({
    ok: true,
    outcome: 'ok',
    status: 200,
    url: `https://${host}/`,
    headers: {},
    body: `<html><head><meta name="klyroo-site-verification" content="${tokenFor(host)}"></head></html>`,
    bytes: 100,
    hops: [],
  });
  const verifiable = (host: string) => host.includes('verified');
  return createVerificationService({
    txtResolvers: [
      async (name) => {
        const host = name.replace(/^_klyroo\./, '');
        return verifiable(host) ? [[`klyroo-verify=${tokenFor(host)}`]] : [];
      },
    ],
    fetchHomepage: async (url, hosts) =>
      verifiable(hosts[0] ?? '')
        ? ok(hosts[0]!)
        : {
            ok: true,
            outcome: 'ok',
            status: 200,
            url,
            headers: {},
            body: '<html><head></head></html>',
            bytes: 26,
            hops: [],
          },
  });
}

export const fixtureCheckout: CheckoutLinks = {
  async checkoutUrl() {
    return null;
  },
  async portalUrl() {
    return null;
  },
};

export const fixtureTestEmail: TestEmailSender = {
  async sendTest(to) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)
      ? { ok: true }
      : { ok: false, reason: 'invalid_address' };
  },
};
