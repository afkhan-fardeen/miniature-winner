-- Append-only audit log. Insert from any server code; admins and owners can read their org's rows.
-- UPDATE/DELETE/TRUNCATE are revoked and also blocked by trigger; only app.prune_history may delete (retention).

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.orgs(id) on delete cascade,     -- null for pre-org events (login, signup)
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('user', 'system', 'service')),
  action text not null check (char_length(action) between 1 and 80),
  target_type text,
  target_id text,
  ip inet,
  user_agent text check (char_length(user_agent) <= 512),
  data jsonb not null default '{}',                              -- never secrets or email bodies
  created_at timestamptz not null default now()
);
create index if not exists audit_log_org_idx on public.audit_log (org_id, created_at desc);
create index if not exists audit_log_created_idx on public.audit_log (created_at);

create or replace function app.audit_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- retention purge sets this transaction-local flag; nothing else may rewrite history
  if coalesce(current_setting('app.audit_purge', true), '') = 'on' and tg_op = 'DELETE' then
    return old;
  end if;
  raise exception 'audit_log is append-only' using errcode = '42501';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function app.audit_log_immutable();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function app.audit_log_immutable();

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;

create policy audit_log_select on public.audit_log for select to authenticated
  using (org_id is not null and app.is_member(org_id, 'admin'));
grant select on public.audit_log to authenticated;
-- Users can record their own actions (Server Actions); they cannot forge another actor or org.
create policy audit_log_insert_user on public.audit_log for insert to authenticated
  with check (
    actor_type = 'user'
    and actor_user_id = (select auth.uid())
    and (org_id is null or app.is_member(org_id, 'member'))
  );
grant insert (org_id, actor_user_id, actor_type, action, target_type, target_id, ip, user_agent, data)
  on public.audit_log to authenticated;

create policy audit_log_insert_engine on public.audit_log for insert to engine with check (true);
create policy audit_log_insert_billing on public.audit_log for insert to billing with check (true);
grant insert on public.audit_log to engine, billing;
grant usage on all sequences in schema public to engine, billing;
