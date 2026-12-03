-- Issues (deduplicated, lifecycle New/Open/Acknowledged/Resolved/Ignored), their event log, alert outbox, prefs.

do $$ begin create type issue_status as enum ('new', 'open', 'acknowledged', 'resolved', 'ignored'); exception when duplicate_object then null; end $$;
do $$ begin create type issue_severity as enum ('info', 'warning', 'critical'); exception when duplicate_object then null; end $$;

create table if not exists public.issues (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  resource_id uuid references public.resources(id) on delete set null,
  issue_type text not null check (issue_type in
    ('url_broken', 'image_missing', 'product_missing', 'redirect_changed', 'redirect_loop', 'seo_changed')),
  severity issue_severity not null,
  status issue_status not null default 'new',
  fingerprint text not null,                      -- e.g. 'url_broken:/products/black-leggings'
  title text not null,
  evidence jsonb not null default '{}',
  first_detected_at timestamptz not null default now(),
  last_detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  acknowledged_by uuid references auth.users(id) on delete set null,
  resolved_by uuid references auth.users(id) on delete set null,   -- null when the engine auto-resolved
  ignored_until timestamptz,
  reopened_count int not null default 0,
  detection_count int not null default 1,         -- ISS-01: repeat detections bump this, never add rows
  consecutive_passes int not null default 0,      -- ISS-06: auto-resolve hysteresis counter
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One active row per problem. Resolved rows fall out of the index so a recurrence starts (or reopens) cleanly.
create unique index if not exists issues_one_active on public.issues (site_id, fingerprint)
  where status in ('new', 'open', 'acknowledged', 'ignored');
create index if not exists issues_org_status_idx on public.issues (org_id, status, severity);
create index if not exists issues_site_detected_idx on public.issues (site_id, last_detected_at desc);
create index if not exists issues_resolved_idx on public.issues (resolved_at) where status = 'resolved';

create table if not exists public.issue_events (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  event text not null check (event in
    ('detected', 'redetected', 'acknowledged', 'resolved', 'reopened', 'ignored', 'severity_changed', 'note')),
  actor_user_id uuid references auth.users(id) on delete set null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists issue_events_issue_idx on public.issue_events (issue_id, created_at);
create index if not exists issue_events_org_idx on public.issue_events (org_id);

-- Lifecycle state machine, exactly the set accepted by test ISS-03 (09-testing.md):
--   new -> open | open -> acknowledged, resolved, ignored | acknowledged -> resolved, ignored
--   resolved -> open (engine only: recurrence) | ignored -> open
create or replace function app.issue_transition_allowed(p_from issue_status, p_to issue_status, p_engine boolean)
returns boolean language sql immutable set search_path = '' as $$
  select case p_from
    when 'new' then p_to = 'open'
    when 'open' then p_to in ('acknowledged', 'resolved', 'ignored')
    when 'acknowledged' then p_to in ('resolved', 'ignored')
    when 'ignored' then p_to = 'open'
    when 'resolved' then p_engine and p_to = 'open'
    else false end;
$$;

-- BEFORE UPDATE (invoker rights: current_user is the caller). Rejects illegal transitions and stamps columns.
create or replace function app.guard_issue_update() returns trigger
language plpgsql set search_path = '' as $$
declare v_user boolean := current_user = 'authenticated';
begin
  if new.status is distinct from old.status then
    if not app.issue_transition_allowed(old.status, new.status, not v_user) then
      raise exception 'issue status transition % -> % is not allowed', old.status, new.status
        using errcode = '23514';
    end if;
    if new.status = 'resolved' then
      new.resolved_at := now();
      new.resolved_by := case when v_user then app.current_uid() else null end;
    end if;
    if new.status = 'acknowledged' and v_user then new.acknowledged_by := app.current_uid(); end if;
    if old.status = 'resolved' and new.status = 'open' then
      new.reopened_count := old.reopened_count + 1;
      new.resolved_at := null;
      new.resolved_by := null;
    end if;
    if new.status <> 'ignored' then new.ignored_until := null; end if;
  end if;
  if v_user then
    -- belt and braces next to column grants: users never move identity or evidence columns
    if new.org_id <> old.org_id or new.site_id <> old.site_id or new.fingerprint <> old.fingerprint then
      raise exception 'immutable issue column' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger issues_guard before update on public.issues
  for each row execute function app.guard_issue_update();

-- AFTER UPDATE: record lifecycle events (definer so users need no INSERT right beyond notes).
create or replace function app.log_issue_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_event text;
begin
  if new.status is distinct from old.status then
    v_event := case
      when old.status = 'resolved' and new.status = 'open' then 'reopened'
      else new.status::text end;
    if v_event in ('acknowledged', 'resolved', 'reopened', 'ignored') then
      insert into public.issue_events (issue_id, org_id, event, actor_user_id, data)
      values (new.id, new.org_id, v_event, (select auth.uid()),
              jsonb_build_object('from', old.status, 'to', new.status));
    end if;
  end if;
  if new.severity is distinct from old.severity then
    insert into public.issue_events (issue_id, org_id, event, actor_user_id, data)
    values (new.id, new.org_id, 'severity_changed', (select auth.uid()),
            jsonb_build_object('from', old.severity, 'to', new.severity));
  end if;
  return null;
end $$;
create trigger issues_log after update on public.issues
  for each row execute function app.log_issue_status();

-- Alerts -------------------------------------------------------------------
do $$ begin create type alert_channel as enum ('email', 'in_app'); exception when duplicate_object then null; end $$;
do $$ begin create type alert_kind as enum ('critical', 'warning', 'info', 'daily_summary', 'weekly_summary', 'system'); exception when duplicate_object then null; end $$;
do $$ begin create type alert_status as enum ('pending', 'sending', 'sent', 'failed', 'suppressed'); exception when duplicate_object then null; end $$;

create table if not exists public.alerts_outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  site_id uuid references public.sites(id) on delete cascade,
  issue_id uuid references public.issues(id) on delete set null,
  channel alert_channel not null,
  kind alert_kind not null,
  dedupe_key text not null,                        -- issue_id:event:cooldown_bucket
  status alert_status not null default 'pending',
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  payload jsonb not null default '{}',
  provider_message_id text,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists alerts_outbox_dedupe_key on public.alerts_outbox (dedupe_key);
create index if not exists alerts_outbox_pending_idx on public.alerts_outbox (next_attempt_at) where status = 'pending';
create index if not exists alerts_outbox_org_idx on public.alerts_outbox (org_id, created_at desc);

create table if not exists public.notification_prefs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  site_id uuid references public.sites(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  critical boolean not null default true,
  warning boolean not null default true,
  info boolean not null default false,
  daily_summary boolean not null default true,
  weekly_summary boolean not null default true,
  cooldown_minutes int not null default 60 check (cooldown_minutes between 5 and 1440),
  extra_recipients text[] not null default '{}' check (cardinality(extra_recipients) <= 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists notification_prefs_scope_key
  on public.notification_prefs (org_id, site_id, user_id) nulls not distinct;
create trigger notification_prefs_touch before update on public.notification_prefs
  for each row execute function app.touch_updated_at();

-- RLS ----------------------------------------------------------------------
alter table public.issues enable row level security;
alter table public.issue_events enable row level security;
alter table public.alerts_outbox enable row level security;
alter table public.notification_prefs enable row level security;
revoke all on public.issues, public.issue_events, public.alerts_outbox, public.notification_prefs from anon, authenticated;

create policy issues_select on public.issues for select to authenticated using (app.is_member(org_id));
create policy issues_update on public.issues for update to authenticated
  using (app.is_member(org_id, 'member')) with check (app.is_member(org_id, 'member'));
grant select on public.issues to authenticated;
grant update (status, ignored_until, acknowledged_by, updated_at) on public.issues to authenticated;
-- No INSERT or DELETE policy for users: only the engine role creates or removes issues.
create policy issues_engine on public.issues for all to engine using (true) with check (true);
grant select, insert, update, delete on public.issues to engine;

create policy issue_events_select on public.issue_events for select to authenticated using (app.is_member(org_id));
-- Users add notes only, as themselves, on an issue of the same org (the subselect runs under issues RLS).
create policy issue_events_note on public.issue_events for insert to authenticated
  with check (
    event = 'note'
    and actor_user_id = (select auth.uid())
    and app.is_member(org_id, 'member')
    and exists (select 1 from public.issues i where i.id = issue_id and i.org_id = issue_events.org_id)
  );
grant select on public.issue_events to authenticated;
grant insert (issue_id, org_id, event, actor_user_id, data) on public.issue_events to authenticated;
create policy issue_events_engine on public.issue_events for all to engine using (true) with check (true);
grant select, insert, delete on public.issue_events to engine;

-- alerts_outbox: members read in-app rows only and can mark them read.
create policy alerts_outbox_select on public.alerts_outbox for select to authenticated
  using (channel = 'in_app' and app.is_member(org_id));
create policy alerts_outbox_mark_read on public.alerts_outbox for update to authenticated
  using (channel = 'in_app' and app.is_member(org_id, 'member'))
  with check (channel = 'in_app' and app.is_member(org_id, 'member'));
grant select on public.alerts_outbox to authenticated;
grant update (read_at) on public.alerts_outbox to authenticated;
create policy alerts_outbox_engine on public.alerts_outbox for all to engine using (true) with check (true);
grant select, insert, update, delete on public.alerts_outbox to engine;

create policy notification_prefs_select on public.notification_prefs for select to authenticated using (app.is_member(org_id));
create policy notification_prefs_write on public.notification_prefs for all to authenticated
  using (app.is_member(org_id, 'admin')) with check (app.is_member(org_id, 'admin'));
grant select, delete on public.notification_prefs to authenticated;
grant update (critical, warning, info, daily_summary, weekly_summary, cooldown_minutes, extra_recipients, updated_at)
  on public.notification_prefs to authenticated;
grant insert (org_id, site_id, user_id, critical, warning, info, daily_summary, weekly_summary, cooldown_minutes, extra_recipients)
  on public.notification_prefs to authenticated;
create policy notification_prefs_engine on public.notification_prefs for select to engine using (true);
grant select on public.notification_prefs to engine;
grant usage on all sequences in schema public to engine;
