-- DEVELOPMENT SEED ONLY. Runs after migrations on `supabase db reset`. Never run in production.
-- Two tenants so cross-tenant isolation is easy to try by hand. Fake users have no password (cannot sign in);
-- create real dev users through the Auth UI and add them to org_members to log in.

insert into auth.users (id, email, aud, role, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'owner-a@example.test', 'authenticated', 'authenticated', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'owner-b@example.test', 'authenticated', 'authenticated', now(), now())
on conflict (id) do nothing;

insert into public.orgs (id, name) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'Org A (seed)'),
  ('bbbbbbbb-1111-0000-0000-000000000001', 'Org B (seed)')
on conflict (id) do nothing;

insert into public.org_members (org_id, user_id, role) values
  ('aaaaaaaa-1111-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('bbbbbbbb-1111-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'owner')
on conflict do nothing;

-- Entitlements go through the same function the Polar webhook uses.
select public.apply_plan('aaaaaaaa-1111-0000-0000-000000000001', 'starter', 'seed_sub_a');
select public.apply_plan('bbbbbbbb-1111-0000-0000-000000000001', 'growth', 'seed_sub_b');

insert into public.sites (id, org_id, domain, display_name, status) values
  ('aaaaaaaa-2222-0000-0000-000000000001', 'aaaaaaaa-1111-0000-0000-000000000001', 'shop-a.example.com', 'Shop A', 'verified'),
  ('bbbbbbbb-2222-0000-0000-000000000001', 'bbbbbbbb-1111-0000-0000-000000000001', 'shop-b.example.com', 'Shop B', 'verified')
on conflict do nothing;
