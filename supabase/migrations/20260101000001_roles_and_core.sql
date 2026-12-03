-- Klyroo Watch v1: roles, helper schema, tenancy core (orgs, members, sites, verifications).
-- Source of truth: docs/plan/03-data.md. Every tenant table enables RLS in the migration that creates it.
-- No secrets here: role passwords are set out of band by the deploy process, never in a migration.

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Roles. NOLOGIN here; a deploy step enables LOGIN and sets the credential from the secret store.
-- (verify) On Supabase, the migration role may need `grant engine to postgres` to manage them.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'engine') then
    create role engine nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'billing') then
    create role billing nologin noinherit;
  end if;
end $$;

-- Default privileges on Supabase grant everything on new public objects to anon/authenticated.
-- Remove that so each table is deny-by-default until explicitly granted (03-data.md, RLS rules).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

grant usage on schema public to engine, billing;
grant usage on schema app to authenticated, engine, billing;

-- ---------------------------------------------------------------------------
-- Enums. Order matters for member_role: role >= 'member' works because lowest is declared first.
-- ---------------------------------------------------------------------------
do $$ begin create type member_role as enum ('viewer', 'member', 'admin', 'owner'); exception when duplicate_object then null; end $$;
do $$ begin create type site_status as enum ('pending_verification', 'verified', 'paused', 'suspended', 'deleted'); exception when duplicate_object then null; end $$;
do $$ begin create type verification_method as enum ('dns_txt', 'meta_tag'); exception when duplicate_object then null; end $$;
do $$ begin create type verification_status as enum ('pending', 'verified', 'failed', 'expired'); exception when duplicate_object then null; end $$;

-- Generic updated_at stamp.
create or replace function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- orgs and membership
-- ---------------------------------------------------------------------------
create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger orgs_touch before update on public.orgs
  for each row execute function app.touch_updated_at();

create table if not exists public.org_members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role member_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists org_members_user_idx on public.org_members (user_id);

-- The single membership check used by every policy. Reads membership live, so a removed member
-- loses access on the next statement (TEN-10). (select auth.uid()) is evaluated once per statement.
create or replace function app.is_member(p_org uuid, p_min member_role default 'viewer')
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.org_members m
    join public.orgs o on o.id = m.org_id
    where m.org_id = p_org
      and m.user_id = (select auth.uid())
      and m.role >= p_min
      and o.deleted_at is null
  );
$$;
revoke all on function app.is_member(uuid, member_role) from public;
grant execute on function app.is_member(uuid, member_role) to authenticated;

-- auth.uid() wrapper so invoker-rights triggers can run for roles without USAGE on the auth schema (engine, billing).
create or replace function app.current_uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select auth.uid();
$$;
revoke all on function app.current_uid() from public;
grant execute on function app.current_uid() to authenticated, engine, billing;

-- Owner count helper (definer, so the invoker-rights trigger below is not limited by RLS).
create or replace function app.owner_count(p_org uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.org_members where org_id = p_org and role = 'owner';
$$;
revoke all on function app.owner_count(uuid) from public;
grant execute on function app.owner_count(uuid) to authenticated, engine, billing;

-- Guard (SECURITY INVOKER on purpose: current_user must be the caller's role, not the owner).
-- An org keeps at least one owner; only owners may grant, change or remove the owner role.
create or replace function app.guard_org_members() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_old_owner boolean := tg_op in ('UPDATE', 'DELETE') and old.role = 'owner';
  v_new_owner boolean := tg_op in ('INSERT', 'UPDATE') and new.role = 'owner';
  v_org uuid := coalesce(old.org_id, new.org_id);
begin
  if current_user = 'authenticated' and (v_old_owner or v_new_owner)
     and not app.is_member(v_org, 'owner') then
    raise exception 'only an owner can change owner memberships' using errcode = '42501';
  end if;
  return coalesce(new, old);   -- BEFORE trigger: returning null would silently cancel the row
end $$;
create trigger org_members_guard before insert or update or delete on public.org_members
  for each row execute function app.guard_org_members();

create or replace function app.require_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.owner_count(coalesce(old.org_id, new.org_id)) = 0
     and exists (select 1 from public.orgs o where o.id = coalesce(old.org_id, new.org_id) and o.deleted_at is null) then
    raise exception 'an organisation must keep at least one owner' using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger org_members_require_owner after update or delete on public.org_members
  deferrable initially deferred for each row execute function app.require_owner();

-- Bootstrap: a new user creates an org and becomes owner in one call (no INSERT policy on orgs).
create or replace function public.create_org(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  insert into public.orgs (name) values (p_name) returning id into v_org;
  insert into public.org_members (org_id, user_id, role) values (v_org, (select auth.uid()), 'owner');
  return v_org;
end $$;
revoke all on function public.create_org(text) from public;
grant execute on function public.create_org(text) to authenticated;

-- ---------------------------------------------------------------------------
-- sites
-- ---------------------------------------------------------------------------
create table if not exists public.sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  domain text not null
    check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$'),
  display_name text,
  status site_status not null default 'pending_verification',
  verified_at timestamptz,
  deleted_at timestamptz,                         -- stamped when status becomes deleted; purge after 30 days
  max_concurrency smallint not null default 2 check (max_concurrency between 1 and 4),  -- engine-only knob
  settings jsonb not null default '{}',           -- merchant-editable; never trusted for politeness limits
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Only one organisation can hold a verified monitor for a domain.
create unique index if not exists sites_one_verified_owner on public.sites (domain) where status in ('verified', 'paused');
create unique index if not exists sites_org_domain on public.sites (org_id, domain) where status <> 'deleted';
create index if not exists sites_org_idx on public.sites (org_id);
create index if not exists sites_deleted_idx on public.sites (deleted_at) where status = 'deleted';
create trigger sites_touch before update on public.sites
  for each row execute function app.touch_updated_at();

-- Clients may only pause/resume or delete; verified and suspended are engine/billing decisions.
create or replace function app.guard_sites() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if current_user = 'authenticated' then
      new.status := 'pending_verification';
      new.verified_at := null;
      new.deleted_at := null;
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if current_user = 'authenticated' and not (
      (old.status = 'verified' and new.status = 'paused')
      or (old.status = 'paused' and new.status = 'verified')
      or (old.status in ('pending_verification', 'verified', 'paused') and new.status = 'deleted')
    ) then
      raise exception 'site status transition % -> % is not allowed', old.status, new.status
        using errcode = '42501';
    end if;
    if new.status = 'deleted' then new.deleted_at := now(); end if;
    if new.status = 'verified' and old.status = 'pending_verification' then new.verified_at := now(); end if;
  end if;
  return new;
end $$;
create trigger sites_guard before insert or update on public.sites
  for each row execute function app.guard_sites();

-- ---------------------------------------------------------------------------
-- site_verifications (token is visible to admins only; created/completed through functions)
-- ---------------------------------------------------------------------------
create table if not exists public.site_verifications (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  method verification_method not null,
  token text not null,
  status verification_status not null default 'pending',
  attempts int not null default 0,
  last_checked_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now()
);
create unique index if not exists site_verifications_token_key on public.site_verifications (token);
create index if not exists site_verifications_site_idx on public.site_verifications (site_id, status);

-- Admin starts a verification. Token = two v4 UUIDs concatenated, hyphens removed (about 244 random bits, built-in generator, no pgcrypto).
create or replace function public.create_site_verification(p_site uuid, p_method verification_method)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_status public.site_status;
begin
  select s.org_id, s.status into v_org, v_status from public.sites s where s.id = p_site;
  if v_org is null or not app.is_member(v_org, 'admin') then
    raise exception 'site not found' using errcode = '42501';
  end if;
  if v_status not in ('pending_verification', 'paused', 'suspended') then
    raise exception 'site is not awaiting verification' using errcode = '22023';
  end if;
  update public.site_verifications v set status = 'expired'
   where v.site_id = p_site and v.status = 'pending';
  return query
    insert into public.site_verifications as sv (site_id, org_id, method, token)
    values (p_site, v_org, p_method, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    returning sv.id, sv.token, sv.expires_at;
end $$;
revoke all on function public.create_site_verification(uuid, verification_method) from public;
grant execute on function public.create_site_verification(uuid, verification_method) to authenticated;

-- Engine calls this after it observed the token on the domain (DNS TXT or homepage meta tag).
-- Refuses if another org already holds a verified monitor on the domain (unique index also enforces it).
create or replace function public.complete_site_verification(p_verification uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.site_verifications%rowtype;
begin
  select * into v from public.site_verifications where id = p_verification for update;
  if not found or v.status <> 'pending' or v.expires_at < now() then return false; end if;
  update public.site_verifications set status = 'verified', last_checked_at = now(), attempts = attempts + 1
   where id = v.id;
  update public.sites set status = 'verified' where id = v.site_id and status in ('pending_verification', 'paused', 'suspended');
  return true;
end $$;
revoke all on function public.complete_site_verification(uuid) from public;
grant execute on function public.complete_site_verification(uuid) to engine;

-- ---------------------------------------------------------------------------
-- RLS and grants for this migration's tables
-- ---------------------------------------------------------------------------
alter table public.orgs enable row level security;
alter table public.org_members enable row level security;
alter table public.sites enable row level security;
alter table public.site_verifications enable row level security;

revoke all on public.orgs, public.org_members, public.sites, public.site_verifications from anon, authenticated;

-- orgs: member reads; admin renames; owner deletes. Creation goes through create_org().
create policy orgs_select on public.orgs for select to authenticated using (app.is_member(id));
create policy orgs_update on public.orgs for update to authenticated
  using (app.is_member(id, 'admin')) with check (app.is_member(id, 'admin'));
create policy orgs_delete on public.orgs for delete to authenticated using (app.is_member(id, 'owner'));
grant select on public.orgs to authenticated;
grant update (name, deleted_at) on public.orgs to authenticated;   -- deleted_at = soft delete (owner check below)
grant delete on public.orgs to authenticated;
create policy orgs_engine on public.orgs for all to engine using (true) with check (true);
grant select, delete on public.orgs to engine;                       -- purge of soft-deleted orgs

-- Soft delete is owner-only even though admins may rename.
create or replace function app.guard_orgs() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.deleted_at is distinct from old.deleted_at and current_user = 'authenticated'
     and not app.is_member(old.id, 'owner') then
    raise exception 'only an owner can delete or restore an organisation' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger orgs_guard before update on public.orgs for each row execute function app.guard_orgs();

-- org_members: members see co-members; admin+ manage (owner rows guarded by trigger above).
create policy org_members_select on public.org_members for select to authenticated using (app.is_member(org_id));
create policy org_members_insert on public.org_members for insert to authenticated with check (app.is_member(org_id, 'admin'));
create policy org_members_update on public.org_members for update to authenticated
  using (app.is_member(org_id, 'admin')) with check (app.is_member(org_id, 'admin'));
create policy org_members_delete on public.org_members for delete to authenticated using (app.is_member(org_id, 'admin'));
grant select, insert, delete on public.org_members to authenticated;
grant update (role) on public.org_members to authenticated;
create policy org_members_engine on public.org_members for select to engine using (true);
grant select on public.org_members to engine;                        -- resolve alert recipients

-- sites: member reads; admin+ writes only display_name/settings/status (status guarded by trigger).
create policy sites_select on public.sites for select to authenticated using (app.is_member(org_id));
create policy sites_insert on public.sites for insert to authenticated with check (app.is_member(org_id, 'admin'));
create policy sites_update on public.sites for update to authenticated
  using (app.is_member(org_id, 'admin')) with check (app.is_member(org_id, 'admin'));
grant select on public.sites to authenticated;
grant insert (org_id, domain, display_name, settings) on public.sites to authenticated;
grant update (display_name, settings, status) on public.sites to authenticated;
create policy sites_engine on public.sites for all to engine using (true) with check (true);
grant select, delete on public.sites to engine;
grant update (status, verified_at, max_concurrency, deleted_at) on public.sites to engine;

-- site_verifications: admin+ read (token visible); no direct client writes.
create policy site_verifications_select on public.site_verifications for select to authenticated
  using (app.is_member(org_id, 'admin'));
grant select on public.site_verifications to authenticated;
create policy site_verifications_engine on public.site_verifications for all to engine using (true) with check (true);
grant select, update, delete on public.site_verifications to engine;
