# Secrets inventory (names only, never values)

Rotate every 90 days and immediately on suspected leak. Only `NEXT_PUBLIC_*` values are browser-safe. `.env*` is gitignored except `.env.example`.

| Name                                                        | Lives in                              | Environments    | Purpose                                                                        |
| ----------------------------------------------------------- | ------------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_MARKETING_URL`          | Vercel (plain)                        | all             | Absolute URLs                                                                  |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel (plain)                        | all             | Browser Supabase client; RLS protects data                                     |
| `DATABASE_URL_ENGINE`                                       | Vercel (Sensitive)                    | per environment | `engine` role via pooler (queue, results, issues)                              |
| `DATABASE_URL_BILLING`                                      | Vercel (Sensitive)                    | per environment | `billing` role; only the verified Polar webhook handler                        |
| `CRON_SECRET`                                               | Vercel (Sensitive)                    | per environment | Auth for `/api/internal/tick` (Vercel Cron sends it as a bearer token: verify) |
| `INTERNAL_WORKER_TOKEN`                                     | Vercel (Sensitive)                    | per environment | Auth for `/api/internal/worker`                                                |
| `RESEND_API_KEY`                                            | Vercel (Sensitive)                    | per environment | Outbound email; separate staging and production keys                           |
| `RESEND_FROM`                                               | Vercel                                | per environment | Sender address                                                                 |
| `RESEND_WEBHOOK_SECRET`                                     | Vercel (Sensitive)                    | per environment | Verifies Resend webhooks                                                       |
| `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`                | Vercel (Sensitive)                    | per environment | Polar API and webhook signature (sandbox outside production)                   |
| `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN`                      | Vercel                                | per environment | Error reporting (DSN is public)                                                |
| `SENTRY_AUTH_TOKEN`                                         | Vercel and GitHub                     | build           | Source map upload                                                              |
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`        | GitHub Actions                        | CI              | Enable `deploy.yml` (absent means deploy jobs skip)                            |
| `SUPABASE_DB_URL_PROD`                                      | GitHub environment `production`       | production      | Migration push, behind manual approval                                         |
| `SUPABASE_ACCESS_TOKEN`                                     | GitHub Actions                        | staging         | Optional staging migrations                                                    |
| Dead-man's switch ping URL                                  | Vercel (name to be chosen when wired) | production      | Heartbeat ping (not yet in code)                                               |
| Backup encryption key                                       | Owner's password manager              | n/a             | Weekly encrypted `pg_dump`                                                     |

Not used in the deployed app: Supabase service-role key. Never put it in Vercel.

## Rotation checklist

1. Generate the new value (32+ random bytes for internal tokens: `openssl rand -hex 32`).
2. Add it in the provider (Resend, Polar, Supabase role password) where a second active key is possible.
3. Update the Vercel variable for the environment, redeploy.
4. Confirm: tick returns 200, one test email sends, Polar sandbox webhook verifies, DB connections healthy.
5. Revoke the old value. Note the date in the incident log.
6. For `engine` and `billing` role passwords: `alter role engine password '...'`, then update the pooler URL in the same maintenance window; connections drop briefly.
7. For `CRON_SECRET`: update Vercel and the `pg_cron` backup job header together, or the backup tick returns 401.
