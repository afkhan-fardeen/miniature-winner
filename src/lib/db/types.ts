/**
 * Hand-written database types mirroring supabase/migrations (no local Supabase was available to run
 * `supabase gen types typescript --local`). Regenerate and diff against this file once the CLI is installed:
 *   pnpm dlx supabase gen types typescript --local > src/lib/db/database.generated.ts
 * Enum unions below must match the SQL enums exactly; tests/unit/db/types.test.ts checks them against the migrations.
 */

export type MemberRole = 'viewer' | 'member' | 'admin' | 'owner';
export type SiteStatus = 'pending_verification' | 'verified' | 'paused' | 'suspended' | 'deleted';
export type VerificationMethod = 'dns_txt' | 'meta_tag';
export type VerificationStatus = 'pending' | 'verified' | 'failed' | 'expired';
export type PlanTier = 'starter' | 'growth' | 'scale';
export type EntitlementState = 'trialing' | 'active' | 'grace' | 'restricted';
export type ResourceKind = 'product' | 'collection' | 'page';
export type ResourceSource = 'sitemap' | 'products_json' | 'manual';
export type ResourceState = 'active' | 'missing' | 'excluded';
export type CheckKind = 'url' | 'img' | 'prs' | 'rdr' | 'seo';
export type JobKind = CheckKind | 'discovery';
export type JobStatus = 'queued' | 'running' | 'done' | 'dead';
export type CheckOutcome = 'ok' | 'suspect' | 'fail' | 'error';
export type IssueStatus = 'new' | 'open' | 'acknowledged' | 'resolved' | 'ignored';
export type IssueSeverity = 'info' | 'warning' | 'critical';
export type IssueType =
  | 'url_broken'
  | 'image_missing'
  | 'product_missing'
  | 'redirect_changed'
  | 'redirect_loop'
  | 'seo_changed';
export type IssueEventName =
  | 'detected'
  | 'redetected'
  | 'acknowledged'
  | 'resolved'
  | 'reopened'
  | 'ignored'
  | 'severity_changed'
  | 'note';
export type AlertChannel = 'email' | 'in_app';
export type AlertKind =
  'critical' | 'warning' | 'info' | 'daily_summary' | 'weekly_summary' | 'system';
export type AlertStatus =
  | 'pending'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'suppressed'
  // Added in migration 9.
  | 'delivered'
  | 'bounced'
  | 'complained'
  | 'cancelled';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type OrgRow = {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};
export type OrgMemberRow = {
  org_id: string;
  user_id: string;
  role: MemberRole;
  created_at: string;
};
export type SiteRow = {
  id: string;
  org_id: string;
  domain: string;
  display_name: string | null;
  status: SiteStatus;
  verified_at: string | null;
  deleted_at: string | null;
  max_concurrency: number;
  settings: Json;
  created_at: string;
  updated_at: string;
};
export type ResourceRow = {
  id: string;
  site_id: string;
  org_id: string;
  kind: ResourceKind;
  url_path: string;
  handle: string | null;
  source: ResourceSource;
  is_watchlisted: boolean;
  state: ResourceState;
  monitored: boolean;
  first_seen_at: string;
  last_seen_at: string;
  last_in_sitemap_at: string | null;
  created_at: string;
  updated_at: string;
};
export type CheckRow = {
  id: string;
  site_id: string;
  org_id: string;
  resource_id: string | null;
  kind: CheckKind;
  interval_seconds: number;
  next_due_at: string;
  last_run_at: string | null;
  last_outcome: CheckOutcome | null;
  last_http_status: number | null;
  consecutive_failures: number;
  enabled: boolean;
  priority: number;
  created_at: string;
  updated_at: string;
};
/** `id` is a bigint in SQL; node-pg returns it as a string. Keep it a string end to end. */
export type JobRow = {
  id: string;
  org_id: string;
  site_id: string;
  check_id: string | null;
  kind: JobKind;
  host: string;
  payload: Json;
  dedupe_key: string;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  priority: number;
  run_after: string;
  locked_by: string | null;
  locked_until: string | null;
  last_error: string | null;
  created_at: string;
  finished_at: string | null;
};
export type IssueRow = {
  id: string;
  org_id: string;
  site_id: string;
  resource_id: string | null;
  issue_type: IssueType;
  severity: IssueSeverity;
  status: IssueStatus;
  fingerprint: string;
  title: string;
  evidence: Json;
  first_detected_at: string;
  last_detected_at: string;
  resolved_at: string | null;
  acknowledged_by: string | null;
  resolved_by: string | null;
  ignored_until: string | null;
  reopened_count: number;
  detection_count: number;
  consecutive_passes: number;
  created_at: string;
  updated_at: string;
};
export type IssueEventRow = {
  id: number;
  issue_id: string;
  org_id: string;
  event: IssueEventName;
  actor_user_id: string | null;
  data: Json;
  created_at: string;
};
export type AlertOutboxRow = {
  id: string;
  org_id: string;
  site_id: string | null;
  issue_id: string | null;
  channel: AlertChannel;
  kind: AlertKind;
  dedupe_key: string;
  status: AlertStatus;
  attempts: number;
  next_attempt_at: string;
  payload: Json;
  provider_message_id: string | null;
  read_at: string | null;
  sent_at: string | null;
  created_at: string;
};
export type EntitlementRow = {
  org_id: string;
  plan: PlanTier;
  state: EntitlementState;
  max_sites: number;
  max_urls: number;
  history_days: number;
  min_interval_seconds: number;
  source_subscription_id: string | null;
  history_prune_after: string | null;
  /** Migration 9: set by trigger when state is 'grace' (7 days), null otherwise. */
  grace_until: string | null;
  created_at: string;
  updated_at: string;
};
export type EmailSuppressionRow = {
  email: string;
  reason: 'bounce' | 'complaint' | 'suppressed';
  source: string;
  created_at: string;
};
export type CheckResultRow = {
  id: string;
  org_id: string;
  site_id: string;
  check_id: string;
  resource_id: string | null;
  job_id: string | null;
  attempt: number;
  outcome: CheckOutcome;
  http_status: number | null;
  response_ms: number | null;
  final_url: string | null;
  redirect_chain: Json | null;
  error_code: string | null;
  observed: Json | null;
  checked_at: string;
};

type Table<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

/** Shape consumed by supabase-js `createClient<Database>()`. Only user-visible tables and RPCs are listed. */
export type Database = {
  public: {
    Tables: {
      orgs: Table<OrgRow>;
      org_members: Table<
        OrgMemberRow,
        Pick<OrgMemberRow, 'org_id' | 'user_id'> & Partial<OrgMemberRow>,
        Pick<OrgMemberRow, 'role'>
      >;
      sites: Table<
        SiteRow,
        Pick<SiteRow, 'org_id' | 'domain'> & Partial<Pick<SiteRow, 'display_name' | 'settings'>>,
        Partial<Pick<SiteRow, 'display_name' | 'settings' | 'status'>>
      >;
      resources: Table<ResourceRow, never, Partial<Pick<ResourceRow, 'is_watchlisted' | 'state'>>>;
      checks: Table<CheckRow, never, never>;
      issues: Table<IssueRow, never, Partial<Pick<IssueRow, 'status' | 'ignored_until'>>>;
      issue_events: Table<
        IssueEventRow,
        Pick<IssueEventRow, 'issue_id' | 'org_id' | 'actor_user_id'> & {
          event: 'note';
          data?: Json;
        },
        never
      >;
      alerts_outbox: Table<AlertOutboxRow, never, Pick<AlertOutboxRow, 'read_at'>>;
      entitlements: Table<EntitlementRow, never, never>;
      check_results: Table<CheckResultRow, never, never>;
    };
    Views: Record<string, never>;
    Functions: {
      create_org: { Args: { p_name: string }; Returns: string };
      create_site_verification: {
        Args: { p_site: string; p_method: VerificationMethod };
        Returns: { id: string; token: string; expires_at: string }[];
      };
    };
    Enums: {
      member_role: MemberRole;
      site_status: SiteStatus;
      issue_status: IssueStatus;
      issue_severity: IssueSeverity;
      check_kind: CheckKind;
      plan_tier: PlanTier;
    };
    CompositeTypes: Record<string, never>;
  };
};
