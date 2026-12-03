-- Job queue: jobs, site_throttle, system_flags and the SQL functions the tick and worker call.
-- Postgres is the queue (FOR UPDATE SKIP LOCKED); pgmq is deliberately not used (02-architecture.md).
-- All queue objects are engine-only: RLS enabled, policies `to engine`, nothing for authenticated/anon.

do $$ begin create type job_status as enum ('queued', 'running', 'done', 'dead'); exception when duplicate_object then null; end $$;

create table if not exists public.jobs (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  check_id uuid references public.checks(id) on delete cascade,
  kind text not null check (kind in ('url', 'img', 'prs', 'rdr', 'seo', 'discovery')),
  host text not null,                              -- politeness key (site domain; image host for image sub-requests)
  payload jsonb not null default '{}',
  dedupe_key text not null,
  status job_status not null default 'queued',
  attempts smallint not null default 0,
  max_attempts smallint not null default 4,
  priority smallint not null default 100,          -- lower runs first
  run_after timestamptz not null default now(),
  locked_by text,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
) with (autovacuum_vacuum_scale_factor = 0.02);    -- ~100k insert/update/delete per day on a 25k-URL site
create unique index if not exists jobs_dedupe_key on public.jobs (dedupe_key);
create index if not exists jobs_queued_idx on public.jobs (priority, run_after) where status = 'queued';
create index if not exists jobs_running_lease_idx on public.jobs (locked_until) where status = 'running';
create index if not exists jobs_running_site_idx on public.jobs (site_id) where status = 'running';
create index if not exists jobs_finished_idx on public.jobs (finished_at) where status in ('done', 'dead');

create table if not exists public.site_throttle (
  host text primary key,
  next_allowed_at timestamptz not null default now(),
  penalty smallint not null default 0 check (penalty between 0 and 4),   -- spacing doubles per step, 250 ms -> 4 s
  healthy_streak int not null default 0,
  updated_at timestamptz not null default now()
);

-- Tiny key/value store for the kill switch and tick heartbeat. Engine reads/writes; clients never.
create table if not exists public.system_flags (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.system_flags (key, value) values ('monitoring.enabled', 'true'::jsonb)
  on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- enqueue_due_checks: due checks of verified sites with a non-restricted entitlement become jobs.
-- Idempotent: dedupe_key = check_id:floor(epoch/interval) so overlapping ticks never double-enqueue.
-- Returns the number of jobs inserted.
-- ---------------------------------------------------------------------------
create or replace function public.enqueue_due_checks(p_limit int default 5000)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not pg_try_advisory_xact_lock(hashtext('enqueue_due_checks')) then return 0; end if;
  if not coalesce((select (f.value)::boolean from public.system_flags f where f.key = 'monitoring.enabled'), true) then
    return 0;
  end if;

  with due as (
    select c.id, c.org_id, c.site_id, c.kind, c.priority, s.domain,
           greatest(c.interval_seconds, e.min_interval_seconds) as ivl
      from public.checks c
      join public.sites s on s.id = c.site_id and s.status = 'verified'
      join public.orgs o on o.id = c.org_id and o.deleted_at is null
      join public.entitlements e on e.org_id = c.org_id and e.state <> 'restricted'
      left join public.resources r on r.id = c.resource_id
     where c.enabled
       and c.next_due_at <= now()
       and (c.resource_id is null or (r.state = 'active' and r.monitored))
     order by c.priority, c.next_due_at
     limit p_limit
       for update of c skip locked
  ), ins as (
    insert into public.jobs (org_id, site_id, check_id, kind, host, priority, dedupe_key, run_after)
    select d.org_id, d.site_id, d.id, d.kind::text, d.domain, d.priority,
           d.id::text || ':' || floor(extract(epoch from now()) / d.ivl)::bigint::text, now()
      from due d
    on conflict (dedupe_key) do nothing
    returning 1
  ), bump as (
    update public.checks c
       set next_due_at = now() + make_interval(secs => d.ivl * (1 + random() * 0.1))   -- up to 10% jitter
      from due d where c.id = d.id
    returning 1
  )
  select count(*) into v_n from ins;   -- bump runs too: unreferenced data-modifying CTEs always execute
  return coalesce(v_n, 0);
end $$;

-- Confirmation job after a first failure: one per (check, attempt_no), delayed (default 60 s), runs first.
create or replace function public.enqueue_confirmation(p_check uuid, p_attempt_no int, p_delay_seconds int default 60)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into public.jobs (org_id, site_id, check_id, kind, host, priority, dedupe_key, run_after)
  select c.org_id, c.site_id, c.id, c.kind::text, s.domain, 5,
         c.id::text || ':confirm:' || p_attempt_no, now() + make_interval(secs => p_delay_seconds)
    from public.checks c join public.sites s on s.id = c.site_id
   where c.id = p_check
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- claim_jobs: leases up to p_limit jobs, honouring the per-site concurrency cap.
-- Advisory lock serialises claims (milliseconds) so two workers cannot both fill one site's cap.
-- Benchmark with 100,000 queued rows (PERF-03 / SCH-03) before relying on it.
-- ---------------------------------------------------------------------------
create or replace function public.claim_jobs(p_limit int, p_worker text, p_site_cap int default 2)
returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce((select (f.value)::boolean from public.system_flags f where f.key = 'monitoring.enabled'), true) then
    return;                                        -- global kill switch: no new claims
  end if;

  perform pg_advisory_xact_lock(hashtext('claim_jobs'));

  -- Reclaim expired leases; a job that has used all attempts goes dead instead of looping forever.
  update public.jobs
     set status = (case when attempts >= max_attempts then 'dead' else 'queued' end)::public.job_status,
         locked_by = null, locked_until = null,
         last_error = coalesce(last_error, 'lease expired'),
         finished_at = case when attempts >= max_attempts then now() else null end
   where status = 'running' and locked_until < now();

  return query
  with running as (
    select j.site_id, count(*) as n from public.jobs j where j.status = 'running' group by j.site_id
  ),
  ranked as (
    select j.id, j.priority, j.run_after,
           row_number() over (partition by j.site_id order by j.priority, j.run_after, j.id) as rn,
           least(p_site_cap, s.max_concurrency) - coalesce(r.n, 0) as free_slots
      from public.jobs j
      join public.sites s on s.id = j.site_id and s.status = 'verified'
      left join running r on r.site_id = j.site_id
     where j.status = 'queued' and j.run_after <= now()
  ),
  picked as (
    select id from ranked
     where rn <= greatest(free_slots, 0)
     order by priority, run_after
     limit p_limit
  ),
  locked as (
    select j.id from public.jobs j join picked p on p.id = j.id
     where j.status = 'queued'
       for update of j skip locked
  )
  update public.jobs j
     set status = 'running', attempts = j.attempts + 1,
         locked_by = p_worker, locked_until = now() + interval '60 seconds'
   where j.id in (select id from locked)
  returning j.*;
end $$;

-- Lease heartbeat, completion and failure with backoff (30 s, 2 min, 10 min; dead after max_attempts).
create or replace function public.extend_lease(p_id bigint, p_worker text, p_seconds int default 60)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update public.jobs set locked_until = now() + make_interval(secs => p_seconds)
     where id = p_id and status = 'running' and locked_by = p_worker returning 1)
  select exists (select 1 from u);
$$;

create or replace function public.complete_job(p_id bigint, p_worker text)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update public.jobs set status = 'done', finished_at = now(), locked_by = null, locked_until = null
     where id = p_id and status = 'running' and locked_by = p_worker returning 1)
  select exists (select 1 from u);
$$;

create or replace function public.fail_job(p_id bigint, p_worker text, p_error text)
returns public.job_status
language plpgsql security definer set search_path = '' as $$
declare j public.jobs%rowtype; v_status public.job_status;
begin
  select * into j from public.jobs where id = p_id and status = 'running' and locked_by = p_worker for update;
  if not found then return null; end if;
  v_status := (case when j.attempts >= j.max_attempts then 'dead' else 'queued' end)::public.job_status;
  update public.jobs
     set status = v_status,
         last_error = left(p_error, 1000),
         locked_by = null, locked_until = null,
         finished_at = case when v_status = 'dead' then now() else null end,
         run_after = now() + make_interval(secs => case j.attempts when 1 then 30 when 2 then 120 else 600 end)
   where id = p_id;
  return v_status;
end $$;

-- ---------------------------------------------------------------------------
-- Politeness slots: one row per host. reserve returns the instant the caller may fire.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_throttle_slot(p_host text, p_spacing_ms int default 250)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare t public.site_throttle%rowtype; v_start timestamptz; v_ms numeric;
begin
  insert into public.site_throttle (host) values (p_host) on conflict (host) do nothing;
  select * into t from public.site_throttle where host = p_host for update;
  v_start := greatest(now(), t.next_allowed_at);
  v_ms := least(p_spacing_ms * power(2, t.penalty), 4000);
  update public.site_throttle
     set next_allowed_at = v_start + make_interval(secs => v_ms / 1000.0), updated_at = now()
   where host = p_host;
  return v_start;
end $$;

-- 429/503: hold the host for Retry-After (default 60 s) and double spacing (max 4 s).
create or replace function public.penalize_host(p_host text, p_retry_after_seconds int default 60)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.site_throttle (host, next_allowed_at, penalty)
  values (p_host, now() + make_interval(secs => p_retry_after_seconds), 1)
  on conflict (host) do update set
    next_allowed_at = greatest(public.site_throttle.next_allowed_at, now() + make_interval(secs => p_retry_after_seconds)),
    penalty = least(public.site_throttle.penalty + 1, 4),
    healthy_streak = 0, updated_at = now();
end $$;

-- Penalty drops by one after 10 consecutive healthy responses.
create or replace function public.record_healthy(p_host text)
returns void language sql security definer set search_path = '' as $$
  update public.site_throttle
     set healthy_streak = case when healthy_streak + 1 >= 10 then 0 else healthy_streak + 1 end,
         penalty = case when healthy_streak + 1 >= 10 then greatest(penalty - 1, 0) else penalty end,
         updated_at = now()
   where host = p_host and penalty > 0;
$$;

-- ---------------------------------------------------------------------------
-- Grants and RLS: engine only.
-- ---------------------------------------------------------------------------
alter table public.jobs enable row level security;
alter table public.site_throttle enable row level security;
alter table public.system_flags enable row level security;
revoke all on public.jobs, public.site_throttle, public.system_flags from anon, authenticated;

create policy jobs_engine on public.jobs for all to engine using (true) with check (true);
create policy site_throttle_engine on public.site_throttle for all to engine using (true) with check (true);
create policy system_flags_engine on public.system_flags for all to engine using (true) with check (true);
grant select, insert, update, delete on public.jobs, public.site_throttle to engine;
grant select, update on public.system_flags to engine;
grant insert on public.system_flags to engine;                         -- tick heartbeat key
grant usage on all sequences in schema public to engine;

do $$
declare f text;
begin
  foreach f in array array[
    'public.enqueue_due_checks(int)',
    'public.enqueue_confirmation(uuid,int,int)',
    'public.claim_jobs(int,text,int)',
    'public.extend_lease(bigint,text,int)',
    'public.complete_job(bigint,text)',
    'public.fail_job(bigint,text,text)',
    'public.reserve_throttle_slot(text,int)',
    'public.penalize_host(text,int)',
    'public.record_healthy(text)'
  ] loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to engine', f);
  end loop;
end $$;
