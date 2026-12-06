/** View models for the UI. They map from src/lib/db rows; the repository hides the data source. */
import type { Severity, IssueStatus } from '@/ui';

export type CheckCode = 'URL' | 'IMG' | 'PRS' | 'RDR' | 'SEO';
export type PlanTier = 'starter' | 'growth' | 'scale';
export type SiteStatus = 'pending_verification' | 'verified' | 'paused' | 'lapsing';

export interface SiteView {
  id: string;
  domain: string;
  status: SiteStatus;
  verifiedAt: string | null;
  urlsMonitored: number;
  openIssues: number;
  criticalIssues: number;
  lastScanAt: string | null;
  nextScanAt: string | null;
  watchlistCount: number;
}

export interface HealthDeduction {
  label: string;
  points: number;
}
export interface OverviewView {
  site: SiteView;
  health: { score: number; delta: number; deductions: HealthDeduction[] };
  counts: { active: number; critical: number; warning: number; resolved7d: number };
  monitors: {
    code: CheckCode;
    status: 'active' | 'scanning' | 'paused' | 'attention';
    note?: string;
  }[];
  activity: { id: string; at: string; text: string; issueId?: string }[];
  checks7d: { day: string; checks: number; failures: number }[];
}

export interface Attempt {
  at: string;
  result: string;
}
export interface IssueView {
  id: string;
  siteId: string;
  kind: CheckCode;
  severity: Severity;
  status: IssueStatus;
  reopened: boolean;
  title: string;
  resourceId: string | null;
  resourcePath: string;
  resourceType: 'product' | 'collection' | 'page';
  firstDetectedAt: string;
  lastDetectedAt: string;
  why: string;
  suggestion: string;
  evidence: { label: string; value: string }[];
  before?: string;
  after?: string;
  attempts: Attempt[];
  history: { at: string; text: string }[];
  ignoredUntil?: string | null;
  isWatchlisted: boolean;
  evidenceExpired?: boolean;
}

export interface IssueFilters {
  kind?: CheckCode;
  severity?: Severity;
  /** Empty means the default set (new, open, acknowledged). */
  status?: IssueStatus | 'active' | 'all';
  q?: string;
  page: number;
}
export interface IssuePage {
  rows: IssueView[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ResourceView {
  id: string;
  siteId: string;
  path: string;
  type: 'product' | 'collection' | 'page';
  state: 'active' | 'missing' | 'excluded';
  isWatchlisted: boolean;
  lastStatus: number | null;
  lastCheckedAt: string | null;
  statusHistory: { at: string; status: number; ms: number }[];
  snapshots: { at: string; title: string; description: string; changed: boolean }[];
}

export interface PlanView {
  tier: PlanTier;
  name: string;
  priceUsd: number;
  maxSites: number;
  maxUrls: number;
  historyDays: number;
}
export interface BillingView {
  plan: PlanView;
  state: 'trialing' | 'active' | 'grace' | 'restricted';
  trialDaysLeft?: number;
  renewsAt: string | null;
  sitesUsed: number;
  urlsUsed: number;
  /** True when a checkout completed but the verified webhook has not arrived yet. */
  confirmingPayment: boolean;
}

export interface NotificationPrefs {
  critical: boolean;
  warning: boolean;
  info: boolean;
  daily: boolean;
  weekly: boolean;
  recipients: string[];
}

export interface WatchlistCandidate {
  resourceId: string;
  path: string;
  type: 'product' | 'collection' | 'page';
  isWatchlisted: boolean;
}

export type AddSiteResult =
  | { ok: true; site: SiteView; shopifySignals: boolean }
  | { ok: false; error: 'invalid' | 'duplicate' | 'limit' | 'unreachable'; message: string };

export type IssueAction =
  | { type: 'acknowledge' }
  | { type: 'resolve' }
  | { type: 'reopen' }
  | { type: 'ignore'; duration: '24h' | '7d' | '30d' | 'forever'; scope: 'resource' | 'kind' }
  | { type: 'expected' };

export interface ActionResult {
  updated: number;
  failed: number;
}

export type ScanStageStatus = 'pending' | 'running' | 'done' | 'failed';
export interface ScanProgress {
  state: 'not_started' | 'running' | 'done';
  elapsedSeconds: number;
  stages: { key: string; label: string; status: ScanStageStatus; count: number; total?: number }[];
  slow: boolean;
  issuesFound: number;
  /** Jobs waiting / running for this site (live view). */
  queued?: number;
  running?: number;
  /** Seconds since any check last finished, or null if none has. */
  lastActivityAgoS?: number | null;
  /** Most recent finished checks, newest first. */
  recent?: { kind: string; path: string; outcome: string; agoS: number }[];
}

export interface Org {
  id: string;
  name: string;
  role: 'viewer' | 'member' | 'admin' | 'owner';
}

/** Everything the screens need. The fixture implementation lives in fixtures.ts; a Supabase one replaces it. */
export interface Repository {
  getOrg(): Promise<Org>;
  listSites(): Promise<SiteView[]>;
  getSite(siteId: string): Promise<SiteView | null>;
  addSite(domain: string): Promise<AddSiteResult>;
  deleteSite(siteId: string): Promise<boolean>;
  getOverview(siteId: string): Promise<OverviewView | null>;
  listIssues(siteId: string, f: IssueFilters): Promise<IssuePage>;
  countOpenIssues(siteId: string): Promise<number>;
  getIssue(siteId: string, issueId: string): Promise<IssueView | null>;
  applyIssueAction(siteId: string, ids: string[], action: IssueAction): Promise<ActionResult>;
  listResources(siteId: string, q?: string): Promise<ResourceView[]>;
  getResource(siteId: string, resourceId: string): Promise<ResourceView | null>;
  setWatchlisted(
    siteId: string,
    resourceId: string,
    on: boolean,
  ): Promise<{ ok: boolean; reason?: 'limit' }>;
  listWatchlistCandidates(siteId: string): Promise<WatchlistCandidate[]>;
  saveWatchlist(siteId: string, resourceIds: string[]): Promise<{ ok: boolean; reason?: 'limit' }>;
  /** Current (or newly issued) ownership token for the site. */
  getVerification(
    siteId: string,
  ): Promise<{ host: string; token: string; createdAt: number } | null>;
  /** Persists a verified outcome. In production the engine completes verification (complete_site_verification). */
  markVerified(siteId: string): Promise<void>;
  getBilling(): Promise<BillingView>;
  getPrefs(): Promise<NotificationPrefs>;
  savePrefs(p: NotificationPrefs): Promise<void>;
}
