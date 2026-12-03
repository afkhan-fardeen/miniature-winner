# Definition of Done

A change is done only when all items are true (10-cicd.md).

- [ ] Acceptance criteria met and demonstrated on a preview deployment.
- [ ] Unit tests for new logic and integration tests for new flows; plan test ids referenced in the PR.
- [ ] New tables have RLS enabled with policies and a pgTAP or PGlite test for cross-tenant denial.
- [ ] Any new outbound HTTP goes through `safeFetch` with private-address and redirect-blocking tests.
- [ ] Error paths handled: timeouts, retries, partial failure, duplicate delivery.
- [ ] No secrets, tokens or page bodies in logs; Sentry events tagged with `site_id` and `job_id`.
- [ ] Accessibility checked: keyboard path, focus, contrast, axe clean.
- [ ] Migrations backward-compatible (expand then contract); `scripts/migrations-check.mjs` clean or destructive flag justified.
- [ ] Feature flag or kill switch exists for anything that can affect third-party sites or send email.
- [ ] Runbook or changelog entry updated.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` green.
