-- Resources (storefront URLs), their images, and the schedule rows (checks).
-- Engine role writes; members read and may only toggle watchlist / exclusion on resources.

do $$ begin create type resource_kind as enum ('product', 'collection', 'page'); exception when duplicate_object then null; end $$;
do $$ begin create type resource_source as enum ('sitemap', 'products_json', 'manual'); exception when duplicate_object then null; end $$;
do $$ begin create type resource_state as enum ('active', 'missing', 'excluded'); exception when duplicate_object then null; end $$;
do $$ begin create type check_kind as enum ('url', 'img', 'prs', 'rdr', 'seo'); exception when duplicate_object then null; end $$;

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  kind resource_kind not null,
  url_path text not null check (url_path like '/%' and char_length(url_path) <= 2048),
  handle text,
  source resource_source not null default 'sitemap',
  is_watchlisted boolean not null default false,
  state resource_state not null default 'active',
  monitored boolean not null default true,       -- false when over the plan URL cap (SCH-06); set by app.apply_url_cap
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_in_sitemap_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists resources_site_path_key on public.resources (site_id, url_path);
create index if not exists resources_site_watch_idx on public.resources (site_id, is_watchlisted);
create index if not exists resources_org_idx on public.resources (org_id);
create index if not exists resources_last_seen_idx on public.resources (last_seen_at);
create trigger resources_touch before update on public.resources
  for each row execute function app.touch_updated_at();

-- Members may only flip watchlist and exclude/un-exclude (invoker rights: current_user is the caller).
create or replace function app.guard_resources() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.state is distinct from old.state and not (
     (old.state in ('active', 'missing') and new.state = 'excluded')
     or (old.state = 'excluded' and new.state = 'active')) then
    raise exception 'resource state transition % -> % is not allowed', old.state, new.state using errcode = '42501';
  end if;
  return new;
end $$;
create trigger resources_guard before update on public.resources
  for each row execute function app.guard_resources();

create table if not exists public.resource_assets (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  image_url text not null check (char_length(image_url) <= 2048),
  position smallint not null default 0,
  host text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists resource_assets_key on public.resource_assets (resource_id, image_url);
create index if not exists resource_assets_site_idx on public.resource_assets (site_id);

create table if not exists public.checks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  resource_id uuid references public.resources(id) on delete cascade,   -- null for site-level checks (sitemap, discovery)
  kind check_kind not null,
  interval_seconds int not null check (interval_seconds >= 60),
  next_due_at timestamptz not null default now(),
  last_run_at timestamptz,
  last_outcome text check (last_outcome in ('ok', 'suspect', 'fail', 'error')),
  last_http_status int,
  consecutive_failures int not null default 0,
  enabled boolean not null default true,
  priority smallint not null default 100,         -- lower runs first; watchlist 10, url 50, others 100+
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists checks_resource_kind_key on public.checks (resource_id, kind);
create unique index if not exists checks_site_kind_key on public.checks (site_id, kind) where resource_id is null;
create index if not exists checks_due_idx on public.checks (next_due_at) where enabled;
create index if not exists checks_site_idx on public.checks (site_id);
create trigger checks_touch before update on public.checks
  for each row execute function app.touch_updated_at();

-- Plan URL cap (SCH-06): watchlist first, then most recently changed; the rest are flagged not monitored.
create or replace function app.apply_url_cap(p_site uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_cap int; v_changed int;
begin
  select coalesce(e.max_urls, 0) into v_cap
    from public.sites s left join public.entitlements e on e.org_id = s.org_id where s.id = p_site;
  with ranked as (
    select r.id,
           row_number() over (order by r.is_watchlisted desc, r.updated_at desc, r.id) as rn
    from public.resources r
    where r.site_id = p_site and r.state = 'active'
  )
  update public.resources r set monitored = (ranked.rn <= coalesce(v_cap, 0))
    from ranked
   where r.id = ranked.id and r.monitored is distinct from (ranked.rn <= coalesce(v_cap, 0));
  get diagnostics v_changed = row_count;
  return v_changed;
end $$;
revoke all on function app.apply_url_cap(uuid) from public;
grant execute on function app.apply_url_cap(uuid) to engine;

-- RLS ----------------------------------------------------------------------
alter table public.resources enable row level security;
alter table public.resource_assets enable row level security;
alter table public.checks enable row level security;
revoke all on public.resources, public.resource_assets, public.checks from anon, authenticated;

create policy resources_select on public.resources for select to authenticated using (app.is_member(org_id));
create policy resources_update on public.resources for update to authenticated
  using (app.is_member(org_id, 'member')) with check (app.is_member(org_id, 'member'));
grant select on public.resources to authenticated;
grant update (is_watchlisted, state) on public.resources to authenticated;
create policy resource_assets_select on public.resource_assets for select to authenticated using (app.is_member(org_id));
create policy checks_select on public.checks for select to authenticated using (app.is_member(org_id));
grant select on public.resource_assets, public.checks to authenticated;

create policy resources_engine on public.resources for all to engine using (true) with check (true);
create policy resource_assets_engine on public.resource_assets for all to engine using (true) with check (true);
create policy checks_engine on public.checks for all to engine using (true) with check (true);
grant select, insert, update, delete on public.resources, public.resource_assets, public.checks to engine;
