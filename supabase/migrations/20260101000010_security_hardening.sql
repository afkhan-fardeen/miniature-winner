-- Migration 10: security hardening from docs/security-review.md. Additive and idempotent (safe to run twice).

-- 1. SEC-31: users could set issues.acknowledged_by to any user id (the column is user-writable). Only the
--    server-stamped value on an acknowledge transition is trusted; everything else is reset to the old value.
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
    if old.status = 'resolved' and new.status = 'open' then
      new.reopened_count := old.reopened_count + 1;
      new.resolved_at := null;
      new.resolved_by := null;
    end if;
    if new.status <> 'ignored' then new.ignored_until := null; end if;
  end if;
  if v_user then
    if new.org_id <> old.org_id or new.site_id <> old.site_id or new.fingerprint <> old.fingerprint then
      raise exception 'immutable issue column' using errcode = '42501';
    end if;
    if new.status = 'acknowledged' and old.status is distinct from 'acknowledged' then
      new.acknowledged_by := app.current_uid();
    else
      new.acknowledged_by := old.acknowledged_by;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- 2. SEC-32: the engine role could rewrite Polar ledger rows (idempotency and ordering evidence). It only
--    needs the Resend ledger; the billing role keeps full access to its own provider rows.
drop policy if exists webhook_events_engine on public.webhook_events;
create policy webhook_events_engine on public.webhook_events for all to engine
  using (provider = 'resend') with check (provider = 'resend');

-- 3. SEC-33: belt and braces against Supabase default privileges and the implicit PUBLIC execute grant:
--    anon (and PUBLIC) can execute nothing in public or app. Helper functions that invoker-rights triggers and
--    policies call keep working because the signed-in and server roles are granted explicitly. Functions that were
--    deliberately restricted to engine or billing stay that way (this only ADDS grants for helpers that had PUBLIC).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig,
           has_function_privilege('public', p.oid, 'execute') as was_public
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app') and p.prokind = 'f'
  loop
    if f.was_public then
      execute format('revoke execute on function %s from public', f.sig);
      execute format('grant execute on function %s to authenticated, engine, billing', f.sig);
    end if;
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;

-- 4. SEC-34: bound user-written free text.
alter table public.issue_events drop constraint if exists issue_events_data_size;
alter table public.issue_events add constraint issue_events_data_size
  check (pg_column_size(data) <= 8192) not valid;
alter table public.sites drop constraint if exists sites_settings_size;
alter table public.sites add constraint sites_settings_size
  check (pg_column_size(settings) <= 16384) not valid;
