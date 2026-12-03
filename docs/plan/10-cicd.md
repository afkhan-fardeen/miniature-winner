## Environments, CI/CD and release process

Every change reaches production through the same path: a pull request, required automated checks, a preview deployment with end-to-end tests, automatic deploy to staging, a staging smoke test, and a manual promotion to production. Database changes are forward-only and backward-compatible, so the app can be rolled back without touching the schema.

### Environments

| Environment | App | Database | Third parties | Purpose |
| --- | --- | --- | --- | --- |
| Local | `next dev` | Supabase CLI (`supabase start`, Docker), seeded with fixture orgs and sites | Fixture storefront server on localhost; email through an `EmailTransport` interface with an in-memory fake; Polar mocked | Daily development and fast tests |
| CI | Built in the pipeline | Ephemeral local Supabase per job | Same fakes as local | Required checks |
| Preview (per PR) | Vercel preview deployment | Shared `staging` Supabase project, isolated by a per-PR schema prefix or, if available on your plan, a Supabase preview branch (verify Supabase Branching availability) | Resend test domain; Polar sandbox | End-to-end tests and design review |
| Staging | Vercel environment tied to `main` | Own Supabase project | Polar sandbox, Resend staging domain, Sentry `staging` environment | Smoke tests, pre-release soak |
| Production | `app.watch.useklyroo.com` and `watch.useklyroo.com` | Own Supabase project with daily backups (confirm point-in-time recovery on your plan) | Polar live, Resend production domain with SPF, DKIM and DMARC, Sentry `production` | Customers |

Rules: preview and staging never point at production data or production keys. The fixture storefront server and the public one-off scan are disabled in production by feature flags where they could be abused. The production monitor never targets a domain that has not passed verification.

### Branching and review

- Trunk-based: `main` is always deployable. Feature branches live at most 3 days.
- Pull requests are required, squash-merged, and need all status checks green plus one review. As a solo developer, self-review against the definition of done below, and let the checks be the second pair of eyes.
- Branch protection blocks force pushes to `main` and requires linear history.
- Conventional commit prefixes (`feat:`, `fix:`, `chore:`) drive a generated changelog.

### Migration workflow

1. Write a migration in `supabase/migrations/<timestamp>_<name>.sql` with the Supabase CLI. Never edit an applied migration.
2. Follow expand and contract: add nullable columns or new tables first, deploy code that writes both, backfill in batches, switch reads, and drop old columns in a later release at least one release after.
3. Every migration that adds a table also enables RLS and adds its policies in the same file.
4. CI runs `supabase db reset` on an empty database to prove migrations apply from scratch, then runs pgTAP tests for RLS, constraints and SQL functions (`claim_jobs`, `app.is_member`, retention sweep).
5. CI regenerates TypeScript types with `supabase gen types` and fails if the committed types differ.
6. Staging receives the migration first on merge. Production receives it during promotion, before the new app version takes traffic.
7. Rollback is forward-only: ship a corrective migration. Before any destructive migration, take a manual `pg_dump` of the affected tables and record its location in the PR. Each migration file starts with a comment describing how to undo it by hand.
8. The app at version N must work against schema N+1 and schema N, which is what makes an instant application rollback safe.

### Secrets management

| Secret | Where it lives | Notes |
| --- | --- | --- |
| Database URLs and `engine` and `billing` role passwords | Vercel environment variables (Sensitive), per environment | No service-role key in the deployed app |
| `RESEND_API_KEY` | Vercel, per environment | Separate keys for staging and production |
| `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET` | Vercel, per environment | Sandbox values outside production |
| `CRON_SECRET`, `INTERNAL_WORKER_TOKEN` | Vercel, per environment | 32+ random bytes, compared in constant time |
| `SENTRY_AUTH_TOKEN`, `SENTRY_DSN` | Vercel and GitHub Actions secrets | DSN is public; auth token is not |
| Supabase access token for CI | GitHub Actions secret | Scoped to migrations on staging; production migration run from a protected environment requiring manual approval |

- Only values that are safe in the browser use the `NEXT_PUBLIC_` prefix (Supabase URL, anon key, Sentry DSN).
- A Zod-validated `env.ts` fails the build and the first request if a required variable is missing or malformed.
- `.env.example` is committed with names and no values. `.env*` files are in `.gitignore`.
- Rotate keys every 90 days and immediately on any suspected leak. Keep a rotation checklist in the repo runbook.
- GitHub secret scanning with push protection is enabled, and gitleaks runs in CI.

### CI/CD pipeline

GitHub Actions workflow with these stages. Stages 2–5 run in parallel after install.

| # | Stage | What it runs | Required to merge |
| --- | --- | --- | --- |
| 1 | Install | pnpm install with a frozen lockfile, cached | Yes |
| 2 | Typecheck | `tsc --noEmit` in strict mode | Yes |
| 3 | Lint and format | ESLint, Prettier check, custom rules (no admin Supabase client outside engine code, no `fetch` to monitored hosts outside the fetcher module, no `console.log` of tokens) | Yes |
| 4 | Unit tests | Vitest with coverage gates: engine and detector at least 90% lines, overall at least 80% | Yes |
| 5 | Security scan | `pnpm audit --prod` and OSV scanner (fail on high or critical), gitleaks, CodeQL, license check | Yes |
| 6 | Database checks | Start Supabase locally, `db reset`, pgTAP (RLS, claim function, retention), types diff | Yes |
| 7 | Integration tests | Vitest against local Supabase and the fixture storefront server: full check flow, issue lifecycle, outbox, Polar webhook handling with signed fixtures | Yes |
| 8 | Build | `next build`, bundle size budget, grep of the client bundle for secret prefixes | Yes |
| 9 | Preview deploy | Vercel preview for the PR | Yes |
| 10 | End-to-end and accessibility | Playwright against the preview: sign-up, add site, verify domain, view issues, billing sandbox flow; axe checks on every page | Yes |
| 11 | Staging deploy | On merge to `main`: migrate staging, deploy, run post-deploy smoke (health route, one end-to-end check against the fixture storefront, heartbeat fresh) | Gate for promotion |

Dependency updates arrive weekly through Renovate or Dependabot, and each update goes through the same pipeline. Security updates are merged within 48 hours.

### Feature flags

A small `feature_flags` table (key, enabled, optional org allowlist) read server-side with a 60-second cache, no third-party vendor in v1.

| Flag | Default | Use |
| --- | --- | --- |
| `monitoring.enabled` | on | Global kill switch: workers stop claiming jobs |
| `monitoring.site_paused:<site_id>` | off | Pause one site during an incident or abuse report |
| `alerts.email.enabled` | on | Stop outgoing email if a bug is spamming |
| `billing.enforce_limits` | on | Turn off enforcement only to unblock a billing bug, with audit log entry |
| `public_scan.enabled` | on in production after launch | One-off public scan, can be shut off if abused |
| `engine.image_checks` | on | Disable a heavy check type without a deploy |

### Release and rollback

Release steps (production):

1. Confirm the staging deployment of the same commit is green and the smoke test passed in the last hour.
2. Check Sentry for new errors in staging and the heartbeat age (under 2 minutes).
3. Run the production migration job from the protected GitHub environment (manual approval).
4. Promote the staging build to production in Vercel.
5. Run the production smoke test: health route, sign-in, tick heartbeat, one watchlist check against a Klyroo-owned test store.
6. Watch error rate, job failure rate and queue depth for 30 minutes. Tag the release in Git.

Rollback steps:

1. Application problem: use Vercel instant rollback to the previous deployment. This is safe because of expand and contract migrations.
2. Engine misbehaving (false positives, hammering a site): set `monitoring.enabled` off, then investigate. Alerts can be stopped separately with `alerts.email.enabled`.
3. Schema problem: ship a forward corrective migration. Restore from the pre-migration `pg_dump` or from backup only if data was damaged.
4. Record every rollback in an incident note with cause, detection time, fix and follow-up test.

### Definition of done

A change is done only when all of these are true:

- [ ] Acceptance criteria met and demonstrated on a preview deployment.
- [ ] Unit tests for new logic and integration tests for new flows, with test ids from the plan referenced in the PR.
- [ ] New tables have RLS enabled with policies and a pgTAP test for cross-tenant denial.
- [ ] Any new outbound HTTP goes through the fetcher and has a test for private-address and redirect blocking.
- [ ] Error paths handled: timeouts, retries, partial failure, duplicate delivery.
- [ ] No secrets, tokens or page bodies in logs; Sentry events tagged with `site_id` and `job_id`.
- [ ] Accessibility checked: keyboard path, focus states, contrast, axe clean.
- [ ] Migrations are backward-compatible and the types diff is clean.
- [ ] Feature flag or kill switch exists for anything that can affect third-party sites or send email.
- [ ] Runbook or changelog entry updated.
