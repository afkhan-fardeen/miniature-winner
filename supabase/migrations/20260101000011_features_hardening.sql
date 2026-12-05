-- Migration 11: member invites, unverified public scan storage, DB-backed rate limiter, security hardening
-- (SEC-37, SEC-38, SEC-42, SEC-43). Additive and idempotent (safe to run twice). Apply after 1-10.

-- ---------------------------------------------------------------------------
-- 1. DB-backed sliding-window rate limiter (SEC-37). Survives serverless restarts and is shared by all instances.
--    Engine role only; the app server calls it over the engine pool before login, signup, reset and public scans.
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limit_events (
  id bigint generated always as identity primary key,
  bucket text not null check (char_length(bucket) between 1 and 200),
  at timestamptz not null default now()
);
create index if not exists rate_limit_events_bucket_idx on public.rate_limit_events (bucket, at desc);
create index if not exists rate_limit_events_at_idx on public.rate_limit_events (at);
alter table public.rate_limit_events enable row level security;
revoke all on public.rate_limit_events from anon, authenticated;

-- Returns true and records the hit when fewer than p_max hits exist in the window; false (nothing recorded) otherwise.
create or replace function public.rate_limit_hit(p_bucket text, p_max int, p_window_seconds int)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if p_bucket is null or char_length(p_bucket) not between 1 and 200
     or p_max not between 1 and 100000 or p_window_seconds not between 1 and 172800 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('rl:' || p_bucket));
  select count(*) into v_n from public.rate_limit_events
   where bucket = p_bucket and at > clock_timestamp() - make_interval(secs => p_window_seconds);
  if v_n >= p_max then return false; end if;
  insert into public.rate_limit_events (bucket, at) values (p_bucket, clock_timestamp());
  return true;
end $$;
revoke all on function public.rate_limit_hit(text, int, int) from public;
grant execute on function public.rate_limit_hit(text, int, int) to engine;

-- ---------------------------------------------------------------------------
-- 2. Unverified one-off public scan results (D3, T16). Never recurring; deleted 24 h after creation.
-- ---------------------------------------------------------------------------
create table if not exists public.public_scans (
  id uuid primary key default gen_random_uuid(),
  domain text not null check (char_length(domain) <= 253),
  ip_hash text not null check (char_length(ip_hash) = 64),        -- sha256(ip + server salt); never the raw address
  status text not null default 'running' check (status in ('running', 'done', 'failed', 'blocked')),
  result jsonb not null default '{}' check (pg_column_size(result) <= 262144),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  expires_at timestamptz not null default now() + interval '24 hours'
    check (expires_at <= created_at + interval '24 hours')
);
create index if not exists public_scans_expires_idx on public.public_scans (expires_at);
create index if not exists public_scans_domain_idx on public.public_scans (domain, created_at desc);
alter table public.public_scans enable row level security;
revoke all on public.public_scans from anon, authenticated;
drop policy if exists public_scans_engine on public.public_scans;
create policy public_scans_engine on public.public_scans for all to engine using (true) with check (true);
grant select, insert, update, delete on public.public_scans to engine;

-- Hourly purge (called from the tick; also safe to schedule with pg_cron). Deletes expired scans, old limiter
-- events and expires stale invites. Returns counts.
create or replace function public.prune_ephemeral() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_scans int; v_rl int; v_inv int;
begin
  delete from public.public_scans where expires_at <= now();
  get diagnostics v_scans = row_count;
  delete from public.rate_limit_events where at < now() - interval '2 days';
  get diagnostics v_rl = row_count;
  update public.org_invites set status = 'expired' where status = 'pending' and expires_at <= now();
  get diagnostics v_inv = row_count;
  return jsonb_build_object('public_scans', v_scans, 'rate_limit_events', v_rl, 'invites_expired', v_inv);
end $$;
revoke all on function public.prune_ephemeral() from public;
grant execute on function public.prune_ephemeral() to engine;

-- ---------------------------------------------------------------------------
-- 3. Member invites. Tokens are stored only as sha256; the plaintext is returned once to the server action that
--    emails it. Members join only through accept_org_invite (direct inserts into org_members are removed below).
-- ---------------------------------------------------------------------------
create table if not exists public.org_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  role member_role not null check (role in ('viewer', 'member', 'admin')),
  token_hash text not null check (char_length(token_hash) = 64),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  resend_count smallint not null default 0,
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now()
);
create unique index if not exists org_invites_pending_email on public.org_invites (org_id, email) where status = 'pending';
create unique index if not exists org_invites_token_hash on public.org_invites (token_hash);
create index if not exists org_invites_org_idx on public.org_invites (org_id, created_at desc);
alter table public.org_invites enable row level security;
revoke all on public.org_invites from anon, authenticated, engine;
drop policy if exists org_invites_select on public.org_invites;
create policy org_invites_select on public.org_invites for select to authenticated using (app.is_member(org_id, 'admin'));
grant select (id, org_id, email, role, status, invited_by, accepted_at, resend_count, last_sent_at, expires_at, created_at)
  on public.org_invites to authenticated;
drop policy if exists org_invites_engine on public.org_invites;
create policy org_invites_engine on public.org_invites for select to engine using (true);
grant select (org_id, email, status, expires_at) on public.org_invites to engine;

create or replace function app.audit(p_org uuid, p_actor uuid, p_action text, p_target uuid, p_data jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (org_id, actor_user_id, actor_type, action, target_type, target_id, data)
  values (p_org, p_actor, case when p_actor is null then 'system' else 'user' end, p_action, 'org_invite', p_target::text, coalesce(p_data, '{}'));
$$;
revoke all on function app.audit(uuid, uuid, text, uuid, jsonb) from public;

create or replace function app.new_invite_token() returns text
language sql volatile security definer set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;
revoke all on function app.new_invite_token() from public;

create or replace function app.hash_token(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_token, 'utf8')), 'hex');
$$;
revoke all on function app.hash_token(text) from public;

-- Admin or owner invites a viewer, member or admin (never an owner). Returns the plaintext token ONCE.
create or replace function public.create_org_invite(p_org uuid, p_email text, p_role member_role)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text;
  v_id uuid;
  v_exp timestamptz;
begin
  if v_uid is null or not app.is_member(p_org, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_role not in ('viewer', 'member', 'admin') then
    raise exception 'role cannot be invited' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if exists (select 1 from public.org_members m join auth.users u on u.id = m.user_id
              where m.org_id = p_org and lower(u.email) = v_email) then
    raise exception 'already a member' using errcode = '23505';
  end if;
  if (select count(*) from public.org_invites i where i.org_id = p_org and i.status = 'pending' and i.expires_at > now()) >= 20 then
    raise exception 'too many pending invitations' using errcode = '54000';
  end if;
  update public.org_invites i set status = 'revoked' where i.org_id = p_org and i.email = v_email and i.status = 'pending';
  v_token := app.new_invite_token();
  insert into public.org_invites as oi (org_id, email, role, token_hash, invited_by)
  values (p_org, v_email, p_role, app.hash_token(v_token), v_uid)
  returning oi.id, oi.expires_at into v_id, v_exp;
  perform app.audit(p_org, v_uid, 'invite.created', v_id, jsonb_build_object('email', v_email, 'role', p_role));
  return query select v_id, v_token, v_exp;
end $$;
revoke all on function public.create_org_invite(uuid, text, member_role) from public;
grant execute on function public.create_org_invite(uuid, text, member_role) to authenticated;

create or replace function public.revoke_org_invite(p_invite uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.org_invites%rowtype;
begin
  select * into v from public.org_invites where id = p_invite for update;
  if not found or not app.is_member(v.org_id, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.status <> 'pending' then return false; end if;
  update public.org_invites set status = 'revoked' where id = v.id;
  perform app.audit(v.org_id, auth.uid(), 'invite.revoked', v.id, jsonb_build_object('email', v.email));
  return true;
end $$;
revoke all on function public.revoke_org_invite(uuid) from public;
grant execute on function public.revoke_org_invite(uuid) to authenticated;

-- Rotates the token and extends expiry. At most 5 resends and one per minute.
create or replace function public.resend_org_invite(p_invite uuid)
returns table (id uuid, email text, role member_role, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v public.org_invites%rowtype; v_token text; v_exp timestamptz;
begin
  select * into v from public.org_invites oi where oi.id = p_invite for update;
  if not found or not app.is_member(v.org_id, 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v.status <> 'pending' then
    raise exception 'invitation is not pending' using errcode = '22023';
  end if;
  if v.resend_count >= 5 or v.last_sent_at > now() - interval '1 minute' then
    raise exception 'resend limit' using errcode = '54000';
  end if;
  v_token := app.new_invite_token();
  v_exp := now() + interval '7 days';
  update public.org_invites oi set token_hash = app.hash_token(v_token), expires_at = v_exp,
         resend_count = oi.resend_count + 1, last_sent_at = now() where oi.id = v.id;
  perform app.audit(v.org_id, auth.uid(), 'invite.resent', v.id, jsonb_build_object('email', v.email));
  return query select v.id, v.email, v.role, v_token, v_exp;
end $$;
revoke all on function public.resend_org_invite(uuid) from public;
grant execute on function public.resend_org_invite(uuid) to authenticated;

-- Accept page preview for the signed-in user: only shown when the invite was sent to their own address.
create or replace function public.preview_org_invite(p_token text)
returns table (org_name text, role member_role, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
  return query
    select o.name, i.role, i.expires_at
      from public.org_invites i join public.orgs o on o.id = i.org_id
     where i.token_hash = app.hash_token(coalesce(p_token, '')) and i.status = 'pending'
       and i.expires_at > now() and i.email = v_email and o.deleted_at is null;
end $$;
revoke all on function public.preview_org_invite(text) from public;
grant execute on function public.preview_org_invite(text) to authenticated;

-- The signed-in user's account email must equal the invited address. One generic error for every failure.
create or replace function public.accept_org_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_email text; v public.org_invites%rowtype;
begin
  if v_uid is null then raise exception 'invitation is not valid' using errcode = '42501'; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid;
  select * into v from public.org_invites i
   where i.token_hash = app.hash_token(coalesce(p_token, '')) for update;
  if not found or v.status <> 'pending' or v.expires_at <= now() or v.email is distinct from v_email
     or not exists (select 1 from public.orgs o where o.id = v.org_id and o.deleted_at is null) then
    raise exception 'invitation is not valid' using errcode = '42501';
  end if;
  insert into public.org_members (org_id, user_id, role) values (v.org_id, v_uid, v.role)
    on conflict (org_id, user_id) do nothing;
  update public.org_invites set status = 'accepted', accepted_by = v_uid, accepted_at = now() where id = v.id;
  perform app.audit(v.org_id, v_uid, 'invite.accepted', v.id, jsonb_build_object('role', v.role));
  return v.org_id;
end $$;
revoke all on function public.accept_org_invite(text) from public;
grant execute on function public.accept_org_invite(text) to authenticated;

-- Member list with emails for the organisation settings page (any member of the org may read co-members).
create or replace function public.list_org_members(p_org uuid)
returns table (user_id uuid, email text, role member_role, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_member(p_org, 'viewer') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at
      from public.org_members m join auth.users u on u.id = m.user_id
     where m.org_id = p_org order by m.created_at;
end $$;
revoke all on function public.list_org_members(uuid) from public;
grant execute on function public.list_org_members(uuid) to authenticated;

-- Direct membership inserts are replaced by invites (an admin could otherwise add any user id without consent).
drop policy if exists org_members_insert on public.org_members;
revoke insert on public.org_members from authenticated;

-- ---------------------------------------------------------------------------
-- 4. SEC-38: notification extra recipients must be members of the org or have a pending invitation.
-- ---------------------------------------------------------------------------
create or replace function app.guard_extra_recipients() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e text;
begin
  if new.extra_recipients is null or cardinality(new.extra_recipients) = 0 then return new; end if;
  if tg_op = 'UPDATE' and new.extra_recipients is not distinct from old.extra_recipients then return new; end if;
  new.extra_recipients := coalesce((select array_agg(distinct lower(btrim(x))) from unnest(new.extra_recipients) x), '{}');
  foreach e in array new.extra_recipients loop
    if not exists (select 1 from public.org_members m join auth.users u on u.id = m.user_id
                    where m.org_id = new.org_id and lower(u.email) = e)
       and not exists (select 1 from public.org_invites i
                        where i.org_id = new.org_id and i.email = e and i.status = 'pending' and i.expires_at > now()) then
      raise exception 'extra recipient must be a member or an invited address' using errcode = '23514';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists notification_prefs_extra_recipients on public.notification_prefs;
create trigger notification_prefs_extra_recipients before insert or update of extra_recipients on public.notification_prefs
  for each row execute function app.guard_extra_recipients();

-- Clean existing rows: keep only addresses that are members of the org (invites need no migration; they were never valid).
update public.notification_prefs p
   set extra_recipients = coalesce((
     select array_agg(x) from unnest(p.extra_recipients) x
      where exists (select 1 from public.org_members m join auth.users u on u.id = m.user_id
                     where m.org_id = p.org_id and lower(u.email) = lower(x))), '{}')
 where cardinality(p.extra_recipients) > 0;

-- ---------------------------------------------------------------------------
-- 5. SEC-43: reject internal suffixes, malformed labels and non-DNS shapes in the database too (IP literals already
--    fail the alphabetic TLD rule). NOT VALID: new and updated rows are checked; legacy rows are validated if clean.
-- ---------------------------------------------------------------------------
alter table public.sites drop constraint if exists sites_domain_public;
alter table public.sites add constraint sites_domain_public check (
  char_length(domain) <= 253
  and domain !~ '\.\.'
  and domain !~ '(^|\.)-|-(\.|$)'
  and domain !~ '[a-z0-9-]{64}'
  and domain !~ '\.(local|localhost|localdomain|internal|intranet|lan|corp|home|home\.arpa|test|invalid|example|onion|arpa)$'
) not valid;
do $$ begin
  alter table public.sites validate constraint sites_domain_public;
exception when check_violation then
  raise notice 'legacy sites rows violate sites_domain_public; constraint left NOT VALID (applies to new rows)';
end $$;

-- ---------------------------------------------------------------------------
-- 6. SEC-42: one verified owner per domain. A different organisation can take a domain over by completing a fresh
--    verification: DNS TXT proof always wins; a meta-tag proof wins only when the holder has not re-verified for
--    7 days. The previous holder's site becomes 'suspended' (it can re-verify) and the takeover is audit-logged.
-- ---------------------------------------------------------------------------
create or replace function public.complete_site_verification(p_verification uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v public.site_verifications%rowtype;
  v_site public.sites%rowtype;
  v_holder record;
begin
  select * into v from public.site_verifications where id = p_verification for update;
  if not found or v.status <> 'pending' or v.expires_at < now() then return false; end if;
  select * into v_site from public.sites where id = v.site_id for update;
  if not found or v_site.status not in ('pending_verification', 'paused', 'suspended') then return false; end if;

  select h.id, h.org_id,
         (select max(sv.last_checked_at) from public.site_verifications sv
           where sv.site_id = h.id and sv.status = 'verified') as last_proof
    into v_holder
    from public.sites h
   where h.domain = v_site.domain and h.id <> v_site.id and h.status in ('verified', 'paused')
   for update;
  if found then
    if v.method = 'dns_txt' or v_holder.last_proof is null or v_holder.last_proof < now() - interval '7 days' then
      update public.sites set status = 'suspended' where id = v_holder.id;
      insert into public.audit_log (org_id, actor_type, action, target_type, target_id, data)
      values (v_holder.org_id, 'system', 'site.domain_taken_over', 'site', v_holder.id::text,
              jsonb_build_object('domain', v_site.domain, 'method', v.method));
      insert into public.audit_log (org_id, actor_type, action, target_type, target_id, data)
      values (v_site.org_id, 'system', 'site.domain_takeover_completed', 'site', v_site.id::text,
              jsonb_build_object('domain', v_site.domain, 'method', v.method));
    else
      return false;
    end if;
  end if;

  update public.site_verifications set status = 'verified', last_checked_at = now(), attempts = attempts + 1
   where id = v.id;
  update public.sites set status = 'verified' where id = v.site_id;
  return true;
end $$;
revoke all on function public.complete_site_verification(uuid) from public;
grant execute on function public.complete_site_verification(uuid) to engine;

-- ---------------------------------------------------------------------------
-- 7. Polar reconciliation marker and breaker support live in public.system_flags (existing table); nothing to add.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 8. D7 URL cap is per plan (organisation), not per site: a Growth org with three sites shares 5,000 monitored URLs.
--    Sites already using the budget keep it; a site gets what is left. Watchlist first, then most recently changed.
-- ---------------------------------------------------------------------------
create or replace function app.apply_url_cap(p_site uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_cap int; v_others int; v_allow int; v_changed int;
begin
  select s.org_id, coalesce(e.max_urls, 0) into v_org, v_cap
    from public.sites s left join public.entitlements e on e.org_id = s.org_id where s.id = p_site;
  if v_org is null then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('urlcap:' || v_org::text));
  select count(*)::int into v_others
    from public.resources r join public.sites s on s.id = r.site_id
   where s.org_id = v_org and s.id <> p_site and s.status in ('verified', 'paused', 'pending_verification')
     and r.state = 'active' and r.monitored;
  v_allow := greatest(coalesce(v_cap, 0) - v_others, 0);
  with ranked as (
    select r.id, row_number() over (order by r.is_watchlisted desc, r.updated_at desc, r.id) as rn
      from public.resources r where r.site_id = p_site and r.state = 'active'
  )
  update public.resources r set monitored = (ranked.rn <= v_allow)
    from ranked
   where r.id = ranked.id and r.monitored is distinct from (ranked.rn <= v_allow);
  get diagnostics v_changed = row_count;
  return v_changed;
end $$;
revoke all on function app.apply_url_cap(uuid) from public;
grant execute on function app.apply_url_cap(uuid) to engine;
