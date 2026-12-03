/**
 * Analytics event stubs (07-ux.md, Analytics events). Typed names, no PII: properties use site_id and org_id,
 * never domain, email or URL paths. The sink is a no-op until a consented PostHog client is wired.
 */
export type AnalyticsEvent =
  | 'signup_completed'
  | 'site_added'
  | 'domain_verification_started'
  | 'domain_verified'
  | 'domain_verification_failed'
  | 'watchlist_saved'
  | 'first_scan_started'
  | 'first_scan_completed'
  | 'issue_viewed'
  | 'issue_status_changed'
  | 'issue_ignored'
  | 'expected_marked'
  | 'watchlist_pinned'
  | 'recheck_requested'
  | 'filter_applied'
  | 'notification_pref_changed'
  | 'email_alert_clicked'
  | 'public_scan_started'
  | 'public_scan_completed'
  | 'public_scan_cta_clicked'
  | 'plan_limit_reached'
  | 'upgrade_cta_clicked'
  | 'checkout_started'
  | 'subscription_activated';

export type AnalyticsProps = Record<string, string | number | boolean | null | undefined>;

const FORBIDDEN_KEYS = /^(domain|host|hostname|email|url|path|href|name|token|ip)$/i;

/** Drops forbidden keys and any string value that looks like an email or URL. */
export function sanitiseProps(props: AnalyticsProps = {}): AnalyticsProps {
  const out: AnalyticsProps = {};
  for (const [k, v] of Object.entries(props)) {
    if (FORBIDDEN_KEYS.test(k)) continue;
    if (typeof v === 'string' && (/@/.test(v) || /^https?:\/\//i.test(v) || v.startsWith('/')))
      continue;
    out[k] = v;
  }
  return out;
}

export type AnalyticsSink = (event: AnalyticsEvent, props: AnalyticsProps) => void;

let sink: AnalyticsSink = () => undefined;
export function setAnalyticsSink(s: AnalyticsSink): void {
  sink = s;
}

export function track(event: AnalyticsEvent, props?: AnalyticsProps): void {
  sink(event, sanitiseProps(props));
}
