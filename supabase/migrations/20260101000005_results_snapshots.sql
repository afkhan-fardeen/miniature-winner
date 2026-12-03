-- Check results (monthly partitions), daily rollups, and change snapshots.
-- Only failures, suspects and transitions are stored as result rows; OK runs update checks + daily stats.

create table if not exists public.check_results (
  id bigint generated always as identity,
  org_id uuid not null references public.orgs(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  check_id uuid not null,
  resource_id uuid,
  job_id bigint,
  attempt smallint not null default 1,
  outcome text not null check (outcome in ('ok', 'suspect', 'fail', 'error')),
  http_status int,
  response_ms int,
  final_url text,
  redirect_chain jsonb,
  error_code text,
  observed jsonb,
  checked_at timestamptz not null default now(),
  primary key (id, checked_at)
) partition by range (checked_at);
-- Plan key (job_id, attempt, checked_at). Postgres requires the partition key in a unique index, so on its own it cannot stop a
-- retry that carries a later checked_at. Real idempotency comes from check_result_keys + insert_check_result() below.
create unique index if not exists check_results_job_attempt_key on public.check_results (job_id, attempt, checked_at);

create table if not exists public.check_result_keys (
  job_id bigint not null,
  attempt smallint not null,
  created_at timestamptz not null default now(),
  primary key (job_id, attempt)
);
create index if not exists check_result_keys_created_idx on public.check_result_keys (created_at);

-- Writes one result row exactly once per (job_id, attempt); returns the new id or null for a duplicate.
-- Both inserts share one transaction, so a failed result insert also releases the key.
create or replace function public.insert_check_result(
  p_org uuid, p_site uuid, p_check uuid, p_resource uuid, p_job bigint, p_attempt int, p_outcome text,
  p_http_status int, p_response_ms int, p_final_url text, p_redirect_chain jsonb, p_error_code text, p_observed jsonb)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_new boolean;
begin
  if p_job is not null then
    insert into public.check_result_keys (job_id, attempt) values (p_job, p_attempt::smallint) on conflict do nothing;
    get diagnostics v_new = row_count;
    if not v_new then return null; end if;
  end if;
  insert into public.check_results (org_id, site_id, check_id, resource_id, job_id, attempt, outcome,
      http_status, response_ms, final_url, redirect_chain, error_code, observed)
  values (p_org, p_site, p_check, p_resource, p_job, p_attempt::smallint, p_outcome,
      p_http_status, p_response_ms, p_final_url, p_redirect_chain, p_error_code, p_observed)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.insert_check_result(uuid, uuid, uuid, uuid, bigint, int, text, int, int, text, jsonb, text, jsonb) from public;
grant execute on function public.insert_check_result(uuid, uuid, uuid, uuid, bigint, int, text, int, int, text, jsonb, text, jsonb) to engine;
create index if not exists check_results_check_idx on public.check_results (check_id, checked_at desc);
create index if not exists check_results_org_idx on public.check_results (org_id, checked_at desc);

-- Creates monthly partitions (current month through p_months_ahead). Each child gets RLS enabled and no client grants,
-- so TEN-08 holds for partitions too. Safe to call repeatedly; pg_cron runs it daily.
create or replace function app.ensure_partitions(p_months_ahead int default 2)
returns int
language plpgsql security definer set search_path = '' as $$
declare m date; v_name text; v_made int := 0;
begin
  for i in 0..p_months_ahead loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    v_name := 'check_results_y' || to_char(m, 'YYYY') || 'm' || to_char(m, 'MM');
    if to_regclass('public.' || v_name) is null then
      execute format(
        'create table public.%I partition of public.check_results for values from (%L) to (%L)',
        v_name, m::timestamptz, (m + interval '1 month')::timestamptz);
      execute format('alter table public.%I enable row level security', v_name);
      execute format('revoke all on public.%I from anon, authenticated', v_name);
      v_made := v_made + 1;
    end if;
  end loop;
  return v_made;
end $$;

-- Detach and drop partitions whose month ended more than p_keep_months ago (13 = longest plan + 1).
create or replace function app.drop_old_partitions(p_keep_months int default 13)
returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_month date; v_dropped int := 0;
begin
  for r in
    select c.relname from pg_inherits i
      join pg_class c on c.oid = i.inhrelid
      join pg_class p on p.oid = i.inhparent
      join pg_namespace n on n.oid = p.relnamespace
     where n.nspname = 'public' and p.relname = 'check_results' and c.relname ~ '^check_results_y\d{4}m\d{2}$'
  loop
    v_month := to_date(substr(r.relname, 16, 4) || substr(r.relname, 21, 2), 'YYYYMM');
    if (v_month + interval '1 month') < (now() at time zone 'utc') - make_interval(months => p_keep_months) then
      execute format('alter table public.check_results detach partition public.%I', r.relname);
      execute format('drop table public.%I', r.relname);
      v_dropped := v_dropped + 1;
    end if;
  end loop;
  return v_dropped;
end $$;

select app.ensure_partitions(2);

create table if not exists public.check_daily_stats (
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  kind check_kind not null,
  day date not null,
  runs int not null default 0,
  failures int not null default 0,
  p95_ms int,
  primary key (site_id, kind, day)
);
create index if not exists check_daily_stats_org_idx on public.check_daily_stats (org_id, day);

-- Snapshots: a new row only when content changes (the engine compares content_hash first).
create table if not exists public.seo_snapshots (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  title text, meta_description text, canonical_url text, robots text,
  content_hash text not null,
  captured_at timestamptz not null default now()
);
create index if not exists seo_snapshots_resource_idx on public.seo_snapshots (resource_id, captured_at desc);
create index if not exists seo_snapshots_org_idx on public.seo_snapshots (org_id);

create table if not exists public.redirect_snapshots (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  source_path text not null,
  destination_path text,
  hops smallint not null default 0,
  chain jsonb,
  captured_at timestamptz not null default now()
);
create index if not exists redirect_snapshots_resource_idx on public.redirect_snapshots (resource_id, captured_at desc);
create index if not exists redirect_snapshots_org_idx on public.redirect_snapshots (org_id);

create table if not exists public.sitemap_snapshots (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  sitemap_url text not null,
  url_count int not null,
  content_hash text not null,
  added_count int not null default 0,
  removed_count int not null default 0,
  fetched_at timestamptz not null default now()
);
create index if not exists sitemap_snapshots_site_idx on public.sitemap_snapshots (site_id, fetched_at desc);

create table if not exists public.sitemap_diffs (
  id bigint generated always as identity primary key,
  snapshot_id uuid not null references public.sitemap_snapshots(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  url_path text not null,
  change text not null check (change in ('added', 'removed'))
);
create index if not exists sitemap_diffs_snapshot_idx on public.sitemap_diffs (snapshot_id);
create index if not exists sitemap_diffs_org_idx on public.sitemap_diffs (org_id);

-- RLS: members read, engine writes, clients never write.
do $$
declare t text;
begin
  foreach t in array array['check_results', 'check_daily_stats', 'seo_snapshots', 'redirect_snapshots',
                           'sitemap_snapshots', 'sitemap_diffs', 'check_result_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t <> 'check_result_keys' then   -- keys carry no org_id and are engine-internal
      execute format('create policy %I on public.%I for select to authenticated using (app.is_member(org_id))', t || '_select', t);
      execute format('grant select on public.%I to authenticated', t);
    end if;
    execute format('create policy %I on public.%I for all to engine using (true) with check (true)', t || '_engine', t);
    execute format('grant select, insert, update, delete on public.%I to engine', t);
  end loop;
end $$;
grant usage on all sequences in schema public to engine;
revoke all on function app.ensure_partitions(int), app.drop_old_partitions(int) from public;
grant execute on function app.ensure_partitions(int) to engine;   -- tick may call it if pg_cron is unavailable
