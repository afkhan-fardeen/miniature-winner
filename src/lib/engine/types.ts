import type { IssueSeverity, IssueType, Json } from '@/lib/db/types';

export type ConditionCode =
  | 'URL.404'
  | 'URL.5XX'
  | 'URL.TIMEOUT'
  | 'URL.LOOP'
  | 'URL.CHAIN'
  | 'URL.SOFT_404'
  | 'IMG.MISSING'
  | 'IMG.NONE'
  | 'PRS.GONE'
  | 'PRS.SITEMAP_ONLY_MISSING'
  | 'PRS.SITEMAP_ANOMALY'
  | 'RDR.DEST_404'
  | 'RDR.LOOP'
  | 'RDR.CHAIN'
  | 'RDR.DEST_CHANGED'
  | 'RDR.IRRELEVANT'
  | 'SEO.TITLE'
  | 'SEO.DESC'
  | 'SEO.CANONICAL'
  | 'SEO.ROBOTS'
  | 'SEO.CASE_ONLY'
  | 'SITE.LOCKED'
  | 'SITE.UNREACHABLE';

/** One detected problem on one subject, before confirmation. */
export interface Finding {
  code: ConditionCode;
  /** Normalised path, image path or SEO field name; '*' for site-wide. */
  subject: string;
  /** Timeout, DNS, TLS or 5xx: needs the longer confirmation ladder. */
  transient: boolean;
  /** Severity modifiers. */
  flags?: { primaryImage?: boolean; noindex?: boolean; offDomain?: boolean; volatile?: boolean };
  detail?: Json;
}

export type RunKind = 'pass' | 'fail' | 'blocked' | 'locked' | 'inconclusive';

/** Result of one check execution (pure data; the worker persists it). */
export interface CheckRun {
  kind: RunKind;
  findings: Finding[];
  httpStatus?: number | null;
  responseMs?: number | null;
  finalUrl?: string | null;
  chain?: Json | null;
  errorCode?: string | null;
  observed?: Json | null;
  retryAfterMs?: number;
}

export interface ResourceFacts {
  path: string;
  kind: 'product' | 'collection' | 'page';
  watchlisted: boolean;
  /** Watchlist, homepage, or collection linked from the homepage navigation. */
  important: boolean;
}

export const ISSUE_TYPE_FOR: Record<string, IssueType> = {
  URL: 'url_broken',
  IMG: 'image_missing',
  PRS: 'product_missing',
  RDR: 'redirect_changed',
  SEO: 'seo_changed',
  SITE: 'url_broken',
};

export type SeverityOverrides = Partial<Record<ConditionCode, IssueSeverity>>;
