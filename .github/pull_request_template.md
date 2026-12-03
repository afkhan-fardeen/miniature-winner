## What and why

## Test ids covered (plan IDs, e.g. URL-03, TEN-02)

## Definition of done (docs/ops/definition-of-done.md)

- [ ] Acceptance criteria met and shown on the preview deployment
- [ ] Unit and integration tests added; plan test ids referenced above
- [ ] New tables have RLS, policies and a cross-tenant denial test
- [ ] New outbound HTTP goes through the fetcher
- [ ] Error paths handled (timeout, retry, partial failure, duplicates)
- [ ] No secrets, tokens or page bodies in logs; Sentry tagged with `site_id` and `job_id`
- [ ] Accessibility checked (keyboard, focus, contrast, axe clean)
- [ ] Migrations backward-compatible; destructive ones have a pg_dump location below
- [ ] Kill switch or flag exists for anything that can affect third-party sites or send email
- [ ] Runbook or changelog updated

## Migration notes (pg_dump location if destructive)

## Rollback plan
