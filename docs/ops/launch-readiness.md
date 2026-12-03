# Launch-readiness checklist (owner actions)

Everything here needs an account, a payment or a DNS record, so code cannot do it. Tick before going live. Platform facts marked (verify) were not confirmed from documentation.

## Hosting and scheduling

- [ ] Create the Vercel project from the GitHub repo; set framework Next.js, Node 24 (verify supported version).
- [ ] Upgrade Vercel to Pro: Hobby crons run once per day with hourly precision ([source](https://vercel.com/docs/cron-jobs/usage-and-pricing)); Pro allows once per minute.
- [ ] After Pro: edit `vercel.json` cron schedule from `0 6 * * *` to `* * * * *`, deploy, confirm the cron log shows per-minute runs.
- [ ] Add all variables from `docs/ops/secrets.md` per environment in Vercel; mark secrets Sensitive.
- [ ] Add GitHub secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`; create GitHub environment `production` with required reviewers and `SUPABASE_DB_URL_PROD`.
- [ ] GitHub: branch protection on `main` (required checks from `ci.yml`, linear history, no force push), secret scanning and push protection, Dependabot or Renovate. Replace `OWNER_GITHUB_HANDLE` in `.github/CODEOWNERS`.

## Supabase

- [ ] Create separate staging and production projects.
- [ ] Apply migrations (`supabase db push`, verify flags); then set passwords for `engine` and `billing` roles and build pooler URLs for `DATABASE_URL_ENGINE` and `DATABASE_URL_BILLING`.
- [ ] Enable extensions `pg_cron` and `pg_net` (Database, Extensions). Migration 8 creates the retention job only if `pg_cron` exists, so enable it first or re-run the schedule statement.
- [ ] Create the backup tick: `pg_cron` every 2 minutes, `net.http_post` to `https://app.watch.useklyroo.com/api/internal/tick` with the cron secret header, only when `tick.heartbeat` is older than 3 minutes.
- [ ] Auth: set Site URL and redirect URLs for `app.watch.useklyroo.com`; configure SMTP via Resend (verify).
- [ ] Backups: confirm daily backups; enable PITR 7-day when the first paying customer arrives (cost: verify). Set up the weekly encrypted `pg_dump` to storage outside Supabase. Do one restore drill.

## Email, billing, errors

- [ ] Resend: add and verify domain `watch.useklyroo.com` (SPF, DKIM, DMARC records); create production and staging API keys; register the webhook to `/api/webhooks/resend` and set `RESEND_WEBHOOK_SECRET`.
- [ ] Polar: create the organisation, three products (Starter $19, Growth $39, Scale $79), sandbox first; register the webhook to `/api/webhooks/polar`; set `POLAR_ACCESS_TOKEN` and `POLAR_WEBHOOK_SECRET`. Confirm product ids match `src/lib/billing/plans.ts`.
- [ ] Sentry: create project, set DSNs and `SENTRY_AUTH_TOKEN` (the SDK may not be wired yet: verify before relying on it).
- [ ] Dead-man's switch: create a Healthchecks-style or Sentry Crons monitor hosted outside Vercel and Supabase and alert to a phone channel. Heartbeat ping is not yet in code.

## DNS and domains

- [ ] `watch.useklyroo.com` points to the marketing deployment (Vercel project domain; CNAME or A record per Vercel's instructions).
- [ ] `app.watch.useklyroo.com` added as a Vercel project domain (CNAME `cname.vercel-dns.com` or the value Vercel shows: verify).
- [ ] Resend DNS records (above) added at the same DNS host.
- [ ] Publish privacy policy, terms and the `/bot` page with an abuse contact.

## Pre-launch gates

- [ ] Walk the release security checklist in `docs/plan/05-security.md`.
- [ ] Production smoke test per `release.md`; flip `public_scan.enabled` only after launch review.
- [ ] Confirm `KLYROO_UI_FIXTURES` and `KLYROO_DEV_GALLERY` are unset in production.
