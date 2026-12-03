# Runbooks

Targets: RPO 24 h in beta (2 min with PITR), RTO 4 h. SLO budgets are in 06-reliability.md. Table names below follow the plan; confirm against `supabase/migrations/` before running SQL.

## 1. Stuck queue (checks late)

- Trigger: oldest queued P0/P1 job over 300 s, or tick gap over 3 minutes.
- Check: `select status, count(*), min(run_after) from public.jobs group by 1;` and `select value from public.system_flags where key='tick.heartbeat';`. Look at Vercel function errors and Supabase connection count.
- Mitigate: confirm the tick is running (Vercel cron log, `pg_cron` backup job history). Call the tick manually: `curl -H "Authorization: Bearer $CRON_SECRET" https://app.watch.useklyroo.com/api/internal/tick`. Expired leases (`locked_until` in the past) are reclaimable by the claim function. Redeploy the last good build.
- Recover: let P0/P1 drain, then requeue dead jobs (runbook 2).
- After: note SLO minutes used; add root cause to the failure-mode table.

## 2. Dead letters

- Trigger: any `dead` job older than 15 minutes (Warning); over 50 (page).
- Check: `select kind, last_error, count(*) from public.jobs where status='dead' group by 1,2 order by 3 desc;`
- Mitigate: fix the cause first (target site blocking us, bug, Supabase pressure). If a bug is hammering a site, set `monitoring.site_paused:<site_id>` or `monitoring.enabled` false.
- Recover: requeue after the fix: `update public.jobs set status='queued', attempts=0, run_after=now(), locked_by=null, locked_until=null where status='dead' and <filter>;` Batch large requeues. Dead webhook rows are repaired by the daily Polar reconcile (when implemented: verify).
- After: add a regression test with the captured response.

## 3. Resend outage or alerts not delivered

- Trigger: outbox age over 5 minutes, or failed sends spike.
- Check: [Resend status](https://resend.com/status) (verify URL), API logs, domain SPF/DKIM/DMARC, bounce and complaint rates.
- Mitigate: the outbox retries with backoff (6 attempts, 30 s to 1 h, failed after 24 h). Critical alerts first. If our domain is damaged, switch `RESEND_FROM` to the fallback sending domain. If a bug is spamming, set `alerts.email.enabled` false.
- Recover: replay failed outbox rows; confirm in-app notifications fired.
- After: review bounce handling and suppression list.

## 4. Polar outage or webhook problems

- Trigger: entitlement sync SLO breach, `dead` webhook events, merchant reports paid but no access.
- Check: Polar status page (verify), webhook delivery log in the Polar dashboard, signature failures in Sentry.
- Mitigate: do NOT grant entitlements by hand-editing from unverified sources. Entitlements come only from verified webhooks. Redeliver failed webhooks from the Polar dashboard. During a long outage, existing entitlements keep working; new signups wait.
- Recover: after redelivery confirm `entitlements` rows match Polar subscriptions. If `billing.enforce_limits` was turned off to unblock someone, turn it back on and record it.
- After: add the failing payload as a signed fixture.

## 5. Dispatcher not ticking

- Trigger: dead-man's switch alert, or heartbeat older than 3 minutes.
- Check: Vercel cron status and deployments (Hobby runs once daily: this is expected on Hobby), `select * from cron.job_run_details order by start_time desc limit 20;`
- Mitigate: call the tick manually (runbook 1), redeploy, verify the `pg_cron` backup runs every 2 minutes.
- After: if Vercel was at fault, evaluate making `pg_cron` the primary.

## 6. Many false alerts

- Check: control probes, Shopify status, recent deploy. Set `alerts.email.enabled` false, run the canary.
- Recover: bulk-resolve affected issues with reason `false_positive_incident`, resume alerts, send a short customer note. Write a blameless note.

## 7. Supabase restore or bad migration

- Trigger: database errors in Sentry, failing health check, failed migration.
- Check: [Supabase status](https://status.supabase.com), connection pool use, last applied migration (`supabase migration list`).
- Mitigate: set `monitoring.enabled` false; roll back the app deploy; ship a forward corrective migration for schema faults.
- Restore (data damage): Dashboard, Database, Backups. Daily backups on Pro keep 7 days; with PITR choose a timestamp ([Supabase backups](https://supabase.com/docs/guides/platform/backups)). Restoring overwrites the project and causes downtime; prefer restoring into a new project and cutting over when possible (verify options). Alternatively `pg_restore` the latest weekly encrypted dump into a scratch project.
- Recover: after restore, re-apply roles passwords and pooler URLs, run `scripts/migrations-check.mjs` against the applied list, resume with `alerts.email.enabled` false for one cycle so recovered state does not trigger false alerts, then re-enable.
- Drill: quarterly restore of the latest dump into a scratch project plus smoke test.

## 8. Key rotation

See the rotation checklist in [secrets.md](secrets.md). Leaked key: rotate first, investigate second, revoke old key within the hour.
