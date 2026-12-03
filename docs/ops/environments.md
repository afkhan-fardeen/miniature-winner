# Environments

Every change moves PR, CI, preview, staging, production. Preview and staging never touch production data or keys.

| Environment      | App                                                                              | Database                                                                                              | Third parties                                                              | Notes                                                                                |
| ---------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Local            | `pnpm dev`; `KLYROO_UI_FIXTURES=1` runs the UI with no credentials               | Supabase CLI (`supabase start`, Docker) or PGlite in unit tests                                       | Fixture storefront in `tests/fixtures/fakestore`; fake email; mocked Polar | Fixture mode is refused on Vercel production                                         |
| CI               | GitHub Actions                                                                   | Postgres 17 service container with `tests/db/bootstrap.sql` shim, then `supabase/migrations` in order | None                                                                       | Required checks in `ci.yml`                                                          |
| Preview (per PR) | Vercel preview                                                                   | Shared staging Supabase project (Branching availability: verify)                                      | Polar sandbox, Resend test domain                                          | Deployed by `deploy.yml` when Vercel secrets exist, or by the Vercel Git integration |
| Staging          | Vercel environment tied to `main` (custom environment needs a paid plan: verify) | Own Supabase project                                                                                  | Polar sandbox, Resend staging domain, Sentry `staging`                     | Smoke tests and soak                                                                 |
| Production       | `app.watch.useklyroo.com` (app), `watch.useklyroo.com` (marketing)               | Own Supabase project, daily backups, PITR from first paying customer                                  | Polar live, Resend production domain, Sentry `production`                  | Manual promotion                                                                     |

## Scheduler per plan tier

| Vercel plan               | `vercel.json` cron                                                                                                                             | Effect                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Hobby (current)           | `0 6 * * *` daily; Hobby allows once per day with hourly precision ([Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)) | Fine for development. Not enough for 15-minute checks |
| Pro (required for launch) | change schedule to `* * * * *` (once per minute allowed on Pro)                                                                                | Meets the tick design in 06-reliability.md            |

Hobby deployment fails if a cron expression runs more than once per day. Do not change `vercel.json` until the project is on Pro. Backup tick: Supabase `pg_cron` plus `pg_net` calling `/api/internal/tick` when `tick.heartbeat` in `system_flags` is older than 3 minutes (see launch-readiness.md).
