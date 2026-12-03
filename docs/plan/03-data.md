## Data model, multi-tenancy and RLS

Every tenant-owned row carries an `org_id`, and Postgres Row Level Security decides who can see it through one membership function, never through an organisation id the browser supplies. Engine tables that clients must never touch have RLS enabled with no policies, and only a least-privilege database role can read or write them.

### Tables

All primary keys are `uuid` (`gen_random_uuid()`) unless stated. Every table has `created_at timestamptz default now()`; mutable tables also have `updated_at`. `org_id` is denormalised onto child tables so policies stay a single indexed lookup.

| Table | Key columns | Keys and indexes | Retention |
| --- | --- | --- | --- |
| `orgs` | `name`, `deleted_at` | PK `id` | Soft delete, hard delete after 30 days |
| `org_members` | `org_id`, `user_id`, `role` (viewer, member, admin, owner) | PK `(org_id, user_id)`; index `(user_id)` | Deleted with org |
| `sites` | `org_id`, `domain` (lowercase), `display_name`, `status` (pending_verification, verified, paused, suspended, deleted), `verified_at`, `settings jsonb` | Unique `(domain)` where status in verified, paused; unique `(org_id, domain)` where not deleted; index `(org_id)` | Hard delete 30 days after status deleted |
| `site_verifications` | `site_id`, `org_id`, `method` (dns_txt, meta_tag), `token`, `status` (pending, verified, failed, expired), `attempts`, `last_checked_at`, `expires_at` | Index `(site_id, status)`; unique `(token)` | 30 days after expiry or verification |
| `resources` | `site_id`, `org_id`, `kind` (product, collection, page), `url_path`, `handle`, `source` (sitemap, products_json, manual), `is_watchlisted`, `state` (active, missing, excluded), `first_seen_at`, `last_seen_at`, `last_in_sitemap_at` | Unique `(site_id, url_path)`; index `(site_id, is_watchlisted)`; index `(org_id)` | Removed 30 days after `last_seen_at` unless an open issue references it |
| `resource_assets` | `resource_id`, `site_id`, `org_id`, `image_url`, `position`, `host` | Unique `(resource_id, image_url)` | Follows `resources` |
| `checks` | `site_id`, `org_id`, `resource_id` (null for site-level checks), `kind` (url, img, prs, rdr, seo), `interval_seconds`, `next_due_at`, `last_run_at`, `last_outcome`, `last_http_status`, `consecutive_failures`, `enabled`, `priority` | Unique `(resource_id, kind)`; unique `(site_id, kind)` where `resource_id is null`; partial index `(next_due_at)` where `enabled` | Follows `resources` |
| `jobs` | `id bigint identity`, `org_id`, `site_id`, `check_id`, `kind`, `host`, `payload`, `dedupe_key`, `status` (queued, running, done, dead), `attempts`, `max_attempts`, `priority`, `run_after`, `locked_by`, `locked_until`, `last_error` | Unique `(dedupe_key)`; partial `(priority, run_after)` where queued; partial `(locked_until)` where running | Done rows deleted after 24 h; dead rows after 30 days |
| `site_throttle` | `host` (PK), `next_allowed_at`, `penalty` | PK `(host)` | Rows idle for 7 days removed |
| `check_results` | `id bigint identity`, `org_id`, `site_id`, `check_id`, `resource_id`, `job_id`, `attempt`, `outcome` (ok, suspect, fail, error), `http_status`, `response_ms`, `final_url`, `redirect_chain jsonb`, `error_code`, `observed jsonb`, `checked_at` | Partitioned by month on `checked_at`; unique `(job_id, attempt, checked_at)`; index `(check_id, checked_at desc)` | Plan history days |
| `check_daily_stats` | `site_id`, `org_id`, `kind`, `day`, `runs`, `failures`, `p95_ms` | PK `(site_id, kind, day)` | Plan history days |
| `seo_snapshots` | `resource_id`, `site_id`, `org_id`, `title`, `meta_description`, `canonical_url`, `robots`, `content_hash`, `captured_at` | Index `(resource_id, captured_at desc)`; a new row only when `content_hash` changes | Plan history days, newest row per resource always kept |
| `redirect_snapshots` | `resource_id`, `site_id`, `org_id`, `source_path`, `destination_path`, `hops`, `chain jsonb`, `captured_at` | Index `(resource_id, captured_at desc)`; new row only on change | Plan history days, newest kept |
| `sitemap_snapshots` | `site_id`, `org_id`, `sitemap_url`, `url_count`, `content_hash`, `added_count`, `removed_count`, `fetched_at` | Index `(site_id, fetched_at desc)` | Plan history days |
| `sitemap_diffs` | `snapshot_id`, `site_id`, `org_id`, `url_path`, `change` (added, removed) | Index `(snapshot_id)` | Follows `sitemap_snapshots` |
| `issues` | See SQL below | Partial unique on `(site_id, fingerprint)`; index `(org_id, status, severity)`; index `(site_id, last_detected_at desc)` | Resolved issues: plan history days |
| `issue_events` | `issue_id`, `org_id`, `event` (detected, redetected, acknowledged, resolved, reopened, ignored, severity_changed, note), `actor_user_id`, `data jsonb` | Index `(issue_id, created_at)` | Follows `issues` |
| `alerts_outbox` | `org_id`, `site_id`, `issue_id`, `channel` (email, in_app), `kind` (critical, warning, info, daily_summary, weekly_summary, system), `dedupe_key`, `status` (pending, sending, sent, failed, suppressed), `attempts`, `next_attempt_at`, `payload jsonb`, `provider_message_id`, `read_at`, `sent_at` | Unique `(dedupe_key)`; partial `(next_attempt_at)` where pending | Sent: 90 days; in-app read: 30 days |
| `notification_prefs` | `org_id`, `site_id` (nullable), `user_id` (nullable), `critical`, `warning`, `info`, `daily_summary`, `weekly_summary`, `cooldown_minutes`, `extra_recipients text[]` | Unique `(org_id, site_id, user_id)` nulls not distinct | Deleted with org |
| `entitlements` | `org_id` (PK), `plan` (starter, growth, scale), `max_sites`, `max_urls`, `history_days`, `min_interval_seconds`, `source_subscription_id`, `updated_at` | PK `org_id` | Kept |
| `subscriptions` | `org_id`, `polar_customer_id`, `polar_subscription_id`, `plan`, `status`, `current_period_end`, `cancel_at_period_end` | Unique `(polar_subscription_id)`; index `(org_id)` | Kept 7 years for accounting (confirm with your accountant) |
| `webhook_events` | `id text` (provider event id), `provider` (polar, resend), `type`, `received_at`, `processed_at`, `status`, `payload jsonb`, `error` | PK `(provider, id)` | 90 days |
| `audit_log` | `id bigint identity`, `org_id`, `actor_user_id`, `actor_type` (user, system, service), `action`, `target_type`, `target_id`, `ip inet`, `user_agent`, `data jsonb` | Index `(org_id, created_at desc)`; insert-only (UPDATE and DELETE revoked) | 365 days |

### Representative SQL

Membership and the policy helper. Enum order matters: `role >= 'member'` works because roles are declared lowest first.

```sql
create schema if not exists app;
create type member_role as enum ('viewer', 'member', 'admin', 'owner');

create table orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table org_members (
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user_idx on org_members (user_id);

create function app.is_member(p_org uuid, p_min member_role default 'viewer')
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = p_org
      and m.user_id = (select auth.uid())
      and m.role >= p_min
  );
$$;
revoke all on function app.is_member(uuid, member_role) from public;
grant usage on schema app to authenticated;
grant execute on function app.is_member(uuid, member_role) to authenticated;
```

Sites, with the rule that only one organisation can hold a verified monitor for a domain:

```sql
create type site_status as enum
  ('pending_verification', 'verified', 'paused', 'suspended', 'deleted');

create table sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  domain text not null
    check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$'),
  display_name text,
  status site_status not null default 'pending_verification',
  verified_at timestamptz,
  settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index sites_one_verified_owner
  on sites (domain) where status in ('verified', 'paused');
create unique index sites_org_domain
  on sites (org_id, domain) where status <> 'deleted';
create index sites_org_idx on sites (org_id);
```

Issues, with one active row per problem and clients limited to status columns:

```sql
create type issue_status as enum ('new', 'open', 'acknowledged', 'resolved', 'ignored');
create type issue_severity as enum ('info', 'warning', 'critical');

create table issues (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  resource_id uuid references resources(id) on delete set null,
  issue_type text not null check (issue_type in
    ('url_broken','image_missing','product_missing','redirect_changed','redirect_loop','seo_changed')),
  severity issue_severity not null,
  status issue_status not null default 'new',
  fingerprint text not null,            -- e.g. 'url_broken:/products/black-leggings'
  title text not null,
  evidence jsonb not null default '{}',
  first_detected_at timestamptz not null default now(),
  last_detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  acknowledged_by uuid references auth.users(id),
  ignored_until timestamptz,
  reopened_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index issues_one_active
  on issues (site_id, fingerprint)
  where status in ('new', 'open', 'acknowledged', 'ignored');
create index issues_org_status_idx on issues (org_id, status, severity);

alter table issues enable row level security;
create policy issues_select on issues for select to authenticated
  using (app.is_member(org_id));
create policy issues_update on issues for update to authenticated
  using (app.is_member(org_id, 'member'))
  with check (app.is_member(org_id, 'member'));
revoke update on issues from authenticated;
grant update (status, ignored_until, acknowledged_by, updated_at) on issues to authenticated;
-- A BEFORE UPDATE trigger rejects transitions outside the lifecycle
-- (e.g. resolved -> acknowledged) and stamps resolved_at / acknowledged_by.
-- No INSERT or DELETE policy: only the engine role creates or removes issues.
```

Queue claim. The advisory lock serialises claims (a few milliseconds each) so two workers cannot both fill the same site's concurrency cap. This is a reference implementation and must be benchmarked with 100,000 queued rows (test PERF-03).

```sql
create function claim_jobs(p_limit int, p_worker text, p_site_cap int default 2)
returns setof jobs
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(hashtext('claim_jobs'));

  update jobs set status = 'queued', locked_by = null, locked_until = null
   where status = 'running' and locked_until < now();

  return query
  with running as (
    select site_id, count(*) as n from jobs where status = 'running' group by site_id
  ),
  ranked as (
    select j.id, j.priority, j.run_after,
           row_number() over (partition by j.site_id order by j.priority, j.run_after) as rn,
           coalesce(r.n, 0) as in_flight
    from jobs j left join running r using (site_id)
    where j.status = 'queued' and j.run_after <= now()
  ),
  picked as (
    select id from ranked
    where rn <= greatest(p_site_cap - in_flight, 0)
    order by priority, run_after
    limit p_limit
  ),
  locked as (
    select j.id from jobs j join picked using (id)
    where j.status = 'queued'
    for update of j skip locked
  )
  update jobs j
     set status = 'running', attempts = j.attempts + 1,
         locked_by = p_worker, locked_until = now() + interval '60 seconds'
   where j.id in (select id from locked)
  returning j.*;
end $$;
```

Monthly partitions for results, created ahead by `pg_cron`:

```sql
create table check_results (
  id bigint generated always as identity,
  org_id uuid not null, site_id uuid not null, check_id uuid not null,
  resource_id uuid, job_id bigint, attempt smallint not null default 1,
  outcome text not null check (outcome in ('ok','suspect','fail','error')),
  http_status int, response_ms int, final_url text,
  redirect_chain jsonb, error_code text, observed jsonb,
  checked_at timestamptz not null default now(),
  primary key (id, checked_at)
) partition by range (checked_at);
-- app.ensure_partitions() runs daily and creates the next two months.
```

### RLS pattern

| Table group | Authenticated SELECT | Authenticated writes | Written by |
| --- | --- | --- | --- |
| `orgs`, `org_members` | Member of the org | Admin and owner only, through Server Actions | User session |
| `sites`, `notification_prefs` | Member | Admin and above | User session |
| `site_verifications` | Admin and above (token visible) | None | Server Action calls a `security definer` function |
| `resources`, `resource_assets`, `checks` | Member | `resources.is_watchlisted` and `state = excluded` only, member and above (column grants) | Engine role |
| `check_results`, `check_daily_stats`, snapshots, `sitemap_diffs` | Member | None | Engine role |
| `issues` | Member | Status columns only, member and above | Engine role creates |
| `issue_events` | Member | Notes only, member and above | Engine role and user |
| `alerts_outbox` | Own in-app rows (`channel = in_app` and member) | `read_at` only | Engine role |
| `entitlements`, `subscriptions` | Member | None | Billing webhook role only |
| `jobs`, `site_throttle`, `webhook_events` | None | None | Engine and billing roles only |
| `audit_log` | Admin and above | None | Any server code, insert only |

Rules that hold everywhere:

1. Every policy calls `app.is_member(org_id, ...)`. No policy reads an org id from request headers, query strings or JWT custom claims that the client can influence.
2. Server Actions receive a resource id, load the row through the user client, and let RLS decide. They never accept an `org_id` field from the browser for authorisation.
3. Every table with `org_id` has RLS enabled in the same migration that creates it. A CI test fails if any table in `public` lacks RLS (test TEN-01).
4. Policies use `(select auth.uid())` inside the helper so Postgres evaluates it once per statement.

### Database roles and the service key

| Role | Used by | Privileges |
| --- | --- | --- |
| `anon` | Marketing site only | None on tenant data. The public one-off scan runs in a Server Action, not through anon queries. |
| `authenticated` | Browser and Server Actions with a user session | RLS-scoped as above |
| `engine` | Tick and worker routes over a direct pooled Postgres connection | Grants on engine tables and functions only. Policies `to engine using (true)`. No access to `subscriptions`, `entitlements` writes, or `auth` schema. |
| `billing` | Polar webhook route | Insert into `webhook_events`; upsert `subscriptions` and `entitlements`. Nothing else. |
| `service_role` | Admin scripts and migrations only | Bypasses RLS. Never present in the deployed app's environment. |

Rules for the Supabase service key: it is not set as a Vercel environment variable for the app; an ESLint `no-restricted-imports` rule bans any admin client in `app/`, `components/` and shared client code; CI greps the built client bundle for the key prefix; engine queries always include `site_id` from the claimed job, never from the payload alone.

### Data volume for a 25,000-URL site

Assumptions: 25,000 product and collection URLs, 2.5 images per product (62,500 images), 200 watchlisted URLs, redirects checked on 5% of URLs (1,250), URL sweep and SEO daily, watchlist every 15 minutes, 5 child sitemaps diffed every 15 minutes. Image checks run per product (one job covers all that product's images): every 6 hours for watchlisted products and daily for the rest. This is a deviation from the 6-hour default in the brief and is flagged as an open question; at 6 hours for all products a single site would add about 190,000 image requests per day.

| Check | Runs per day | HTTP requests per day |
| --- | --- | --- |
| URL sweep | 25,000 | 25,000 |
| Watchlist URL (200 × 96) | 19,200 | 19,200 |
| Sitemap diff (5 × 96) | 480 | 480 |
| Image (200 × 4 + 24,800 × 1) | 25,600 | about 64,000 |
| Redirect (1,250 × 4) | 5,000 | 5,000 |
| SEO | 25,000 | 25,000 |
| Total | about 100,000 | about 139,000 |

At the default 4 requests per second per site, 139,000 requests use about 9.6 hours of throttled capacity a day.

| Storage item | Rows | Approx. size |
| --- | --- | --- |
| Static state (`resources`, `resource_assets`, `checks`, initial `seo_snapshots`) | about 190,000 | about 60 MB, about 90 MB with indexes |
| `check_results` if every run were stored | 100,000 per day | about 30 MB per day, about 11 GB per year |
| `check_results` with write-on-change (failures, suspects, transitions, about 1.5%) | about 1,500 per day | about 0.45 MB per day, about 165 MB per year |
| `check_daily_stats` | 5 per day | negligible |
| `jobs` churn, kept 24 h | about 100,000 per day | about 25 MB, constant |
| SEO and redirect snapshots after initial load (about 1% change per month) | about 250 per month | negligible |

The design therefore stores a result row only for failures, suspect results and state transitions. OK results update the `checks` summary and the daily rollup. Because `jobs` takes about 100,000 inserts, updates and deletes per day for a site this size, set aggressive autovacuum on it (`autovacuum_vacuum_scale_factor = 0.02`) and delete done rows hourly in batches.

### Retention by plan

| Data | Starter | Growth | Scale |
| --- | --- | --- | --- |
| Issues, `issue_events`, failure and transition rows in `check_results` | 30 days | 90 days | 365 days |
| SEO, redirect and sitemap snapshots (newest row always kept) | 30 days | 90 days | 365 days |
| `check_daily_stats` | 30 days | 90 days | 365 days |
| Sent alerts | 90 days | 90 days | 90 days |
| `webhook_events` | 90 days | 90 days | 90 days |
| `audit_log` | 365 days | 365 days | 365 days |

### Pruning strategy

- **Nightly job:** `pg_cron` runs `app.retention_sweep()` at 03:00 UTC. For each organisation it deletes rows older than `entitlements.history_days` in batches of 5,000 with a short sleep between batches, so no statement holds locks for long.
- **Partitions:** `check_results` is partitioned monthly. `app.ensure_partitions()` creates the next two months daily. Partitions older than 13 months (the longest plan plus one month) are detached and dropped, which is instant. Shorter plans are pruned by batched deletes inside live partitions.
- **Downgrades:** history older than the new plan limit is deleted after a 7-day grace period, with an email warning on day 0.
- **Site and org deletion:** the site is marked `deleted`, monitoring stops immediately, and a nightly purge hard-deletes its rows within 30 days. Organisation deletion cascades after 30 days.
- **Verification:** a CI integration test seeds old rows for each plan and asserts the sweep removes exactly the rows outside the window (test REL-09).
