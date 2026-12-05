-- Migration 9: gaps found while wiring notifications, billing and the engine (docs/notifications-billing-notes.md).
-- Additive and idempotent: safe on top of migrations 1-8 and safe to run twice.
--
-- NOTE on ALTER TYPE ... ADD VALUE: a new enum value cannot be USED in the same transaction that adds it.
-- Nothing below uses the new values, so running the whole file in one transaction (Supabase SQL editor) is fine
-- on Postgres 12+. Do not add statements here that reference 'delivered', 'bounced', 'complained' or 'cancelled'.

-- 1. alert_status: delivery lifecycle values from the plan's state machine.
alter type alert_status add value if not exists 'delivered';
alter type alert_status add value if not exists 'bounced';
alter type alert_status add value if not exists 'complained';
alter type alert_status add value if not exists 'cancelled';

-- 2. Global address suppression list (hard bounces, complaints). Engine-only: members never read it.
create table if not exists public.email_suppressions (
  email text primary key check (email = lower(email)),
  reason text not null check (reason in ('bounce', 'complaint', 'suppressed')),
  source text not null default 'unknown',
  created_at timestamptz not null default now()
);
alter table public.email_suppressions enable row level security;
revoke all on public.email_suppressions from public, anon, authenticated;
do $$ begin
  create policy email_suppressions_engine on public.email_suppressions for all to engine using (true) with check (true);
exception when duplicate_object then null; end $$;
grant select, insert, update, delete on public.email_suppressions to engine;
-- Billing needs no access: Polar webhooks never touch suppressions.

-- 3. Grace period expiry. grace_until is stamped by a trigger when state becomes 'grace' (7 days) and cleared otherwise,
-- so apply_plan() and the billing role need no change.
alter table public.entitlements add column if not exists grace_until timestamptz;

create or replace function app.entitlement_grace() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.state = 'grace' then
    if tg_op = 'INSERT' or old.state is distinct from 'grace' or new.grace_until is null then
      new.grace_until := coalesce(new.grace_until, now() + interval '7 days');
    end if;
  else
    new.grace_until := null;
  end if;
  return new;
end $$;
drop trigger if exists entitlements_grace on public.entitlements;
create trigger entitlements_grace before insert or update on public.entitlements
  for each row execute function app.entitlement_grace();

-- Engine tick: move expired grace periods to restricted. Definer, because the engine cannot write entitlements.
create or replace function public.expire_grace_periods() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.entitlements set state = 'restricted'
   where state = 'grace' and grace_until is not null and grace_until <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.expire_grace_periods() from public, anon, authenticated;
grant execute on function public.expire_grace_periods() to engine;

-- 4. Recipient emails for the outbox drain. The engine role cannot read auth.users and the deployed app holds no
-- service-role key, so this definer function returns emails only for users who are members of some org.
create or replace function public.lookup_member_emails(p_user_ids uuid[])
returns table (user_id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text from auth.users u
   where u.id = any(p_user_ids) and u.email is not null
     and exists (select 1 from public.org_members m where m.user_id = u.id);
$$;
revoke all on function public.lookup_member_emails(uuid[]) from public, anon, authenticated;
grant execute on function public.lookup_member_emails(uuid[]) to engine;

-- 5. Verification tokens live 14 days (05-security.md) to match src/lib/security TOKEN_TTL_MS; migration 1 used 7.
-- Applies to tokens created from now on; pending tokens keep their existing expiry.
alter table public.site_verifications alter column expires_at set default now() + interval '14 days';
