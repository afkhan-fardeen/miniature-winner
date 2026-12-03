-- Retention and pruning (03-data.md "Retention by plan" and "Pruning strategy").
-- app.prune_history(batch) deletes at most `batch` rows per table per call and returns per-table counts;
-- app.retention_sweep() is a PROCEDURE that loops it with COMMIT + short sleep between batches so no
-- statement holds locks for long. pg_cron calls it at 03:00 UTC when the extension exists.
-- These run as the migration owner (cron/admin). Not granted to engine, authenticated or anon.

-- Downgrade grace: history beyond the new plan limit is kept until history_prune_after (7 days after downgrade).
alter table public.entitlements add column if not exists history_prune_after timestamptz;

create or replace function public.apply_plan(
  p_org uuid, p_plan plan_tier, p_subscription text, p_state entitlement_state default 'active')
returns void
language plpgsql security definer set search_path = '' as $$
declare l record; v_old_days int;
begin
  select * into l from app.plan_limits(p_plan);
  select e.history_days into v_old_days from public.entitlements e where e.org_id = p_org;
  insert into public.entitlements as e
    (org_id, plan, state, max_sites, max_urls, history_days, source_subscription_id)
  values (p_org, p_plan, p_state, l.max_sites, l.max_urls, l.history_days, p_subscription)
  on conflict (org_id) do update set
    plan = excluded.plan, state = excluded.state, max_sites = excluded.max_sites,
    max_urls = excluded.max_urls, history_days = excluded.history_days,
    source_subscription_id = excluded.source_subscription_id,
    history_prune_after = case
      when v_old_days is not null and excluded.history_days < v_old_days then now() + interval '7 days'
      when excluded.history_days >= coalesce(v_old_days, 0) then null
      else e.history_prune_after end;
end $$;
revoke all on function public.apply_plan(uuid, plan_tier, text, entitlement_state) from public;
grant execute on function public.apply_plan(uuid, plan_tier, text, entitlement_state) to billing;

-- Helper: effective cutoff for an org. Orgs without an entitlement use the 30-day Starter window.
create or replace function app.history_cutoff(p_days int) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - make_interval(days => coalesce(p_days, 30));
$$;

create or replace function app.prune_history(p_batch int default 5000)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  n int; r jsonb := '{}'::jsonb;
begin
  -- audit_log deletions are blocked by trigger except under this transaction-local flag.
  perform set_config('app.audit_purge', 'on', true);

  -- check_results (live partitions; whole old partitions are dropped by app.drop_old_partitions)
  with d as (
    select cr.id, cr.checked_at from public.check_results cr
    left join public.entitlements e on e.org_id = cr.org_id
    where cr.checked_at < app.history_cutoff(e.history_days)
      and (e.history_prune_after is null or e.history_prune_after <= now())
    limit p_batch)
  delete from public.check_results t using d where t.id = d.id and t.checked_at = d.checked_at;
  get diagnostics n = row_count; r := r || jsonb_build_object('check_results', n);

  -- resolved issues (issue_events follow by cascade)
  delete from public.issues where ctid = any (array(
    select i.ctid from public.issues i left join public.entitlements e on e.org_id = i.org_id
     where i.status = 'resolved' and i.resolved_at < app.history_cutoff(e.history_days)
       and (e.history_prune_after is null or e.history_prune_after <= now())
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('issues', n);

  delete from public.check_daily_stats where ctid = any (array(
    select s.ctid from public.check_daily_stats s left join public.entitlements e on e.org_id = s.org_id
     where s.day < (app.history_cutoff(e.history_days))::date
       and (e.history_prune_after is null or e.history_prune_after <= now())
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('check_daily_stats', n);

  -- snapshots: newest row per resource / site is always kept
  delete from public.seo_snapshots where ctid = any (array(
    select s.ctid from public.seo_snapshots s left join public.entitlements e on e.org_id = s.org_id
     where s.captured_at < app.history_cutoff(e.history_days)
       and (e.history_prune_after is null or e.history_prune_after <= now())
       and exists (select 1 from public.seo_snapshots n where n.resource_id = s.resource_id and n.captured_at > s.captured_at)
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('seo_snapshots', n);

  delete from public.redirect_snapshots where ctid = any (array(
    select s.ctid from public.redirect_snapshots s left join public.entitlements e on e.org_id = s.org_id
     where s.captured_at < app.history_cutoff(e.history_days)
       and (e.history_prune_after is null or e.history_prune_after <= now())
       and exists (select 1 from public.redirect_snapshots n where n.resource_id = s.resource_id and n.captured_at > s.captured_at)
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('redirect_snapshots', n);

  delete from public.sitemap_snapshots where ctid = any (array(
    select s.ctid from public.sitemap_snapshots s left join public.entitlements e on e.org_id = s.org_id
     where s.fetched_at < app.history_cutoff(e.history_days)
       and (e.history_prune_after is null or e.history_prune_after <= now())
       and exists (select 1 from public.sitemap_snapshots n
                    where n.site_id = s.site_id and n.sitemap_url = s.sitemap_url and n.fetched_at > s.fetched_at)
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('sitemap_snapshots', n);

  -- alerts: sent 90 days, in-app read 30 days, failed/suppressed 90 days
  delete from public.alerts_outbox where ctid = any (array(
    select a.ctid from public.alerts_outbox a
     where (a.status = 'sent' and a.sent_at < now() - interval '90 days')
        or (a.channel = 'in_app' and a.read_at < now() - interval '30 days')
        or (a.status in ('failed', 'suppressed') and a.created_at < now() - interval '90 days')
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('alerts_outbox', n);

  delete from public.webhook_events where ctid = any (array(
    select w.ctid from public.webhook_events w where w.received_at < now() - interval '90 days' limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('webhook_events', n);

  -- audit log: 365 days per 03-data.md (05-security.md says 400; see handoff conflict note)
  delete from public.audit_log where id = any (array(
    select a.id from public.audit_log a where a.created_at < now() - interval '365 days' limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('audit_log', n);

  -- jobs: done after 24 h, dead after 30 days
  delete from public.jobs where ctid = any (array(
    select j.ctid from public.jobs j
     where (j.status = 'done' and j.finished_at < now() - interval '24 hours')
        or (j.status = 'dead' and j.finished_at < now() - interval '30 days')
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('jobs', n);

  delete from public.check_result_keys where ctid = any (array(
    select k.ctid from public.check_result_keys k where k.created_at < now() - interval '30 days' limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('check_result_keys', n);

  delete from public.site_throttle where ctid = any (array(
    select t.ctid from public.site_throttle t where t.updated_at < now() - interval '7 days' limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('site_throttle', n);

  delete from public.site_verifications where ctid = any (array(
    select v.ctid from public.site_verifications v
     where v.expires_at < now() - interval '30 days'
        or (v.status = 'verified' and v.last_checked_at < now() - interval '30 days')
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('site_verifications', n);

  -- resources not seen for 30 days, unless an unresolved issue still references them
  delete from public.resources where ctid = any (array(
    select x.ctid from public.resources x
     where x.last_seen_at < now() - interval '30 days'
       and not exists (select 1 from public.issues i
                        where i.resource_id = x.id and i.status in ('new', 'open', 'acknowledged', 'ignored'))
     limit p_batch));
  get diagnostics n = row_count; r := r || jsonb_build_object('resources', n);

  -- deleted sites and soft-deleted orgs: hard delete after 30 days (cascades). Few per pass: cascades are heavy.
  delete from public.sites where ctid = any (array(
    select s.ctid from public.sites s where s.status = 'deleted' and s.deleted_at < now() - interval '30 days' limit 20));
  get diagnostics n = row_count; r := r || jsonb_build_object('sites', n);

  delete from public.orgs where id = any (array(
    select o.id from public.orgs o where o.deleted_at < now() - interval '30 days' limit 20));
  get diagnostics n = row_count; r := r || jsonb_build_object('orgs', n);

  return r;
end $$;
revoke all on function app.prune_history(int) from public;
revoke all on function app.history_cutoff(int) from public;

-- Loops prune_history with COMMIT between batches until a pass deletes nothing (max 500 passes per run).
create or replace procedure app.retention_sweep(p_batch int default 5000)
language plpgsql as $$
declare r jsonb; v_total int; v_pass int := 0;
begin
  loop
    r := app.prune_history(p_batch);
    select coalesce(sum(value::int), 0) into v_total from jsonb_each_text(r);
    exit when v_total = 0 or v_pass >= 500;
    v_pass := v_pass + 1;
    commit;
    perform pg_sleep(0.05);
  end loop;
  perform app.drop_old_partitions(13);
  perform app.ensure_partitions(2);
end $$;
revoke all on procedure app.retention_sweep(int) from public;

-- Hourly job-table housekeeping so the 100k-rows/day churn never waits for the nightly sweep.
create or replace function app.prune_jobs(p_batch int default 5000, p_max_batches int default 20)
returns int
language plpgsql set search_path = '' as $$
declare n int; v_total int := 0;
begin
  for i in 1..p_max_batches loop
    delete from public.jobs where ctid = any (array(
      select j.ctid from public.jobs j
       where (j.status = 'done' and j.finished_at < now() - interval '24 hours')
          or (j.status = 'dead' and j.finished_at < now() - interval '30 days')
       limit p_batch));
    get diagnostics n = row_count;
    v_total := v_total + n;
    exit when n < p_batch;
  end loop;
  return v_total;
end $$;
revoke all on function app.prune_jobs(int, int) from public;

-- pg_cron schedules, only where the extension is available (Supabase: enable pg_cron first; (verify) plan/extension schema).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('klyroo-retention-sweep', '0 3 * * *', 'call app.retention_sweep()');
    perform cron.schedule('klyroo-ensure-partitions', '10 0 * * *', 'select app.ensure_partitions(2)');
    perform cron.schedule('klyroo-prune-jobs', '17 * * * *', 'select app.prune_jobs()');
  else
    raise notice 'pg_cron not available: run app.retention_sweep() nightly and app.prune_jobs() hourly from another scheduler';
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end $$;
