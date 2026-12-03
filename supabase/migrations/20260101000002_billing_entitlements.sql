-- Entitlements, subscriptions, webhook ledger. Written only by the `billing` role (verified Polar webhooks);
-- members can read their own org's rows. Plan limits per BRIEF D7.

do $$ begin create type plan_tier as enum ('starter', 'growth', 'scale'); exception when duplicate_object then null; end $$;
-- 08-notifications-billing.md models state (trialing/active/grace/restricted); stored here, see conflicts in handoff.
do $$ begin create type entitlement_state as enum ('trialing', 'active', 'grace', 'restricted'); exception when duplicate_object then null; end $$;

create table if not exists public.entitlements (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  plan plan_tier not null,
  state entitlement_state not null default 'active',
  max_sites int not null check (max_sites >= 0),
  max_urls int not null check (max_urls >= 0),
  history_days int not null check (history_days between 1 and 3650),
  min_interval_seconds int not null default 900 check (min_interval_seconds >= 60),  -- 15 min on every plan in v1
  source_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger entitlements_touch before update on public.entitlements
  for each row execute function app.touch_updated_at();

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  polar_customer_id text,
  polar_subscription_id text not null,
  plan plan_tier not null,
  status text not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists subscriptions_polar_key on public.subscriptions (polar_subscription_id);
create index if not exists subscriptions_org_idx on public.subscriptions (org_id);
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function app.touch_updated_at();

-- Idempotency ledger: the provider event id is the key, so a replayed webhook is acknowledged and ignored.
create table if not exists public.webhook_events (
  id text not null,
  provider text not null check (provider in ('polar', 'resend')),
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  payload jsonb,
  error text,
  primary key (provider, id)
);
create index if not exists webhook_events_received_idx on public.webhook_events (received_at);

-- Single place where plan numbers live (D7). Billing webhook handler calls apply_plan(); nothing else writes entitlements.
create or replace function app.plan_limits(p_plan plan_tier)
returns table (max_sites int, max_urls int, history_days int)
language sql immutable set search_path = '' as $$
  select v.s, v.u, v.d from (values
    ('starter'::public.plan_tier, 1, 500, 30),
    ('growth'::public.plan_tier, 3, 5000, 90),
    ('scale'::public.plan_tier, 10, 25000, 365)
  ) v(plan, s, u, d) where v.plan = p_plan;
$$;

create or replace function public.apply_plan(
  p_org uuid, p_plan plan_tier, p_subscription text, p_state entitlement_state default 'active')
returns void
language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  select * into l from app.plan_limits(p_plan);
  insert into public.entitlements as e
    (org_id, plan, state, max_sites, max_urls, history_days, source_subscription_id)
  values (p_org, p_plan, p_state, l.max_sites, l.max_urls, l.history_days, p_subscription)
  on conflict (org_id) do update set
    plan = excluded.plan, state = excluded.state, max_sites = excluded.max_sites,
    max_urls = excluded.max_urls, history_days = excluded.history_days,
    source_subscription_id = excluded.source_subscription_id;
end $$;
revoke all on function public.apply_plan(uuid, plan_tier, text, entitlement_state) from public;
grant execute on function public.apply_plan(uuid, plan_tier, text, entitlement_state) to billing;

-- Site cap per plan, enforced for end users (invoker rights so current_user is the caller).
-- No entitlement yet: one site may be added (pending verification) so onboarding works before checkout;
-- monitoring still needs an entitlement (see enqueue_due_checks).
-- Definer helpers let the invoker-rights trigger see all of the org's sites and its entitlement.
create or replace function app.org_site_count(p_org uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.sites where org_id = p_org and status <> 'deleted';
$$;
revoke all on function app.org_site_count(uuid) from public;
grant execute on function app.org_site_count(uuid) to authenticated;
create or replace function app.enforce_site_limit() returns trigger
language plpgsql set search_path = '' as $$
declare v_max int;
begin
  if current_user <> 'authenticated' then return new; end if;
  select coalesce(app.org_max_sites(new.org_id), 1) into v_max;
  if app.org_site_count(new.org_id) >= v_max then
    raise exception 'plan_site_limit: % sites allowed', v_max using errcode = '53400';
  end if;
  return new;
end $$;
create or replace function app.org_max_sites(p_org uuid) returns int
language sql stable security definer set search_path = '' as $$
  select max_sites from public.entitlements where org_id = p_org;
$$;
revoke all on function app.org_max_sites(uuid) from public;
grant execute on function app.org_max_sites(uuid) to authenticated;
create trigger sites_enforce_limit before insert on public.sites
  for each row execute function app.enforce_site_limit();

-- RLS ----------------------------------------------------------------------
alter table public.entitlements enable row level security;
alter table public.subscriptions enable row level security;
alter table public.webhook_events enable row level security;
revoke all on public.entitlements, public.subscriptions, public.webhook_events from anon, authenticated;

create policy entitlements_select on public.entitlements for select to authenticated using (app.is_member(org_id));
create policy subscriptions_select on public.subscriptions for select to authenticated using (app.is_member(org_id));
grant select on public.entitlements, public.subscriptions to authenticated;

-- billing: insert/upsert only what the webhook handler needs.
create policy entitlements_billing on public.entitlements for all to billing using (true) with check (true);
create policy subscriptions_billing on public.subscriptions for all to billing using (true) with check (true);
create policy webhook_events_billing on public.webhook_events for all to billing using (true) with check (true);
grant select, insert, update on public.entitlements, public.subscriptions to billing;
grant select, insert, update on public.webhook_events to billing;
grant select on public.orgs to billing;
create policy orgs_billing on public.orgs for select to billing using (true);

-- engine: reads entitlements (never writes) and keeps the webhook ledger for Resend events.
create policy entitlements_engine on public.entitlements for select to engine using (true);
grant select on public.entitlements to engine;
create policy webhook_events_engine on public.webhook_events for all to engine using (true) with check (true);
grant select, insert, update, delete on public.webhook_events to engine;
