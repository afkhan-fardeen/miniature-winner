# Release, migration and rollback checklist

Database changes are forward-only and backward-compatible, so an app rollback never needs a schema rollback.

## Migration rules

1. New file `supabase/migrations/<14-digit-timestamp>_<name>.sql`. Never edit an applied migration.
2. Expand then contract: add nullable columns or tables, deploy code writing both, backfill in batches, switch reads, drop later (at least one release).
3. New table: enable RLS and add policies in the same file.
4. Start each file with a comment describing manual undo.
5. Run `node scripts/migrations-check.mjs --applied-file applied.txt` (names from `supabase migration list`). It lists pending files and exits 1 on DROP, TRUNCATE, DELETE without WHERE, column type change or drop, RENAME, DISABLE RLS. Override with `--allow-destructive` only after a manual `pg_dump` of affected tables; record its location in the PR.
6. App version N must work on schema N and N+1.

## Release steps (production)

1. All CI jobs green on `main`; staging deployment of the same commit smoke-tested within the last hour.
2. Sentry: no new staging errors. `tick.heartbeat` age under 2 minutes.
3. Security checklist (05-security.md "Release security checklist") re-read; tick every item or record the exception.
4. Run the `Deploy` workflow with `promote_to_production` (environment approval), or apply manually: migrations first (`supabase db push`, verify flags), then promote the build in Vercel.
5. Production smoke: `/` and `/bot` load, sign-in works, tick returns 200 and heartbeat updates, one watchlist check against a Klyroo-owned test store.
6. Watch error rate, job failure rate and queue depth for 30 minutes. Tag the release in Git.

## Rollback

1. App problem: Vercel instant rollback to the previous deployment (safe because of expand and contract).
2. Engine misbehaving (false positives, hammering a site): set `monitoring.enabled` to false (SQL below), then investigate. Stop email separately with `alerts.email.enabled`.
3. Schema problem: ship a forward corrective migration. Restore from the pre-migration `pg_dump` or backup only if data was damaged.
4. Write an incident note: cause, detection time, fix, follow-up test.

```sql
-- kill switch on / off (run as a privileged role; engine role also has update on system_flags)
update public.system_flags set value = 'false'::jsonb, updated_at = now() where key = 'monitoring.enabled';
update public.system_flags set value = 'true'::jsonb,  updated_at = now() where key = 'monitoring.enabled';
-- pause one site
insert into public.system_flags (key, value) values ('monitoring.site_paused:<site_id>', 'true'::jsonb)
  on conflict (key) do update set value = excluded.value, updated_at = now();
```

The queue functions read `monitoring.enabled` directly (migration 4), so claiming stops on the next call. Application-level reads are cached 60 s. Record flag changes in the incident note (audit log entry where available).

## Flags

| Flag                               | Default          | Wired in code                                                | Use                      |
| ---------------------------------- | ---------------- | ------------------------------------------------------------ | ------------------------ |
| `monitoring.enabled`               | on               | Yes (SQL queue functions and `src/lib/flags`)                | Global kill switch       |
| `monitoring.site_paused:<site_id>` | off              | Helper only (`isSitePaused`); engine wiring pending (verify) | Pause one site           |
| `alerts.email.enabled`             | on               | Helper only; notifications wiring pending (verify)           | Stop email               |
| `billing.enforce_limits`           | on               | Helper only (verify)                                         | Billing bug escape hatch |
| `public_scan.enabled`              | off until launch | Helper only (verify)                                         | One-off public scan      |
| `engine.image_checks`              | on               | Helper only (verify)                                         | Disable image checks     |
