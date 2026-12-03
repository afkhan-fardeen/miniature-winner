## Reliability and robustness

The design assumes every component can fail, repeat or arrive late: jobs are idempotent, alerts go through a transactional outbox, and the system alerts the operator when monitoring itself stops.

### SLOs and error budgets

| SLO | SLI | Target | Window | Error budget |
| --- | --- | --- | --- | --- |
| Monitoring availability | Minutes in which the dispatcher ticked at least once per 2 minutes and P0/P1 queue age p95 is under 5 minutes | 99.9% | 30 days | 43.2 minutes |
| Check freshness | T0 checks started within 2 minutes of schedule | 99% | 30 days | 1% of T0 checks may start late |
| Alert latency | Confirmed Critical issue to Resend accepting the email | 99% within 2 minutes | 30 days | 1% of Critical alerts |
| First scan | Domain verified to first results, sites up to 500 URLs | 95% within 5 minutes | 30 days | 5% of first scans |
| False positives | Critical issues resolved as "not reproducible" within 10 minutes or marked "false alarm" by the merchant | Under 2% | 30 days | About 2 per 100 Critical issues |
| Entitlement sync | Polar webhook received to `org_entitlements` updated | 99.9% within 60 seconds | 30 days | 43 events per 43,200 |
| Dashboard availability | Successful non-5xx page loads | 99.9% | 30 days | 43.2 minutes |

Budget policy: if 50% of any budget is spent in the first half of the window, new feature work pauses until the cause is fixed. If a budget is exhausted, the next sprint is reliability only. These are initial targets, not guarantees to customers.

### Failure modes

| Failure | Detection | Mitigation | User-visible behaviour |
| --- | --- | --- | --- |
| Queue stalls (workers stop claiming) | `queue_oldest_age_s` for P0/P1 over 300 s; dispatcher tick gap over 3 min | Watchdog restarts the tick via the backup trigger; page operator at 10 min; shed P3 then P2 | "Last checked" times age; site shows "Monitoring delayed" after 2x interval |
| Worker times out mid-job | Function duration limit; job lease (`locked_until`) expires | Jobs are under 60 s and the function limit is much higher ([Vercel default 300 s with Fluid compute](https://vercel.com/docs/functions/configuring-functions/duration)); a reaper requeues expired leases and the job retries under the same job key | None, unless retries are exhausted |
| Duplicate delivery of a job | `job_key` unique violation | `INSERT ... ON CONFLICT DO NOTHING`; second worker exits early | None |
| Target site down vs our network down | Canary probes fail; cross-site failure correlation | See "Telling their outage from ours" below | One site-wide issue instead of many URL issues, or no alert if the cause is ours |
| Resend outage or rate limit | Send errors; 429; outbox age over 5 min | Outbox retries with backoff. Resend's default limit is [10 requests per second per team](https://resend.com/docs/api-reference/rate-limit), so batch and pace sends | Alerts arrive late; in-app notifications still appear immediately |
| Resend quota exceeded | 429 with `daily_quota_exceeded` or `monthly_quota_exceeded` | Page operator; queue holds Critical first; upgrade plan | Info and summary emails delayed first |
| Polar webhook delayed, duplicated or out of order | `webhook_events.event_id` unique; event timestamp older than `subscription.last_event_at` | Process once, apply only newer events, never trust the checkout redirect; reconcile with a daily Polar API sweep | Plan change shows "Processing" for up to 60 s, then updates |
| Supabase outage | Health check fails; connection errors in Sentry | App serves a read-only maintenance page; workers pause and back off; alerts suppressed with a flag so nothing false is sent on recovery | Dashboard banner; monitoring gap shown honestly in history |
| Vercel cron skipped or late | `system_heartbeat` older than 3 min | Backup trigger from Supabase `pg_cron` calls the dispatcher when the heartbeat is stale ([cron ticks are per minute on Pro](https://vercel.com/docs/cron-jobs/usage-and-pricing); `pg_net` availability: verify) | None if the backup fires |
| Thundering herd at top of hour | Queue depth spike at :00 | Per-resource hash jitter on `next_check_at`; per-site caps; load shedding by priority | None |
| Poison job (always fails) | `jobs.attempts` over 5 | Set status `dead`, record `failed_infra` on the run, continue | Resource shows "Check failing, we are looking into it" after 3 failed runs |
| Target blocks or rate limits us | `blocked_rate` over 20% | Adaptive concurrency, `degraded` site state, no content issues from blocked runs | "Our checks are being limited" notice |
| Bad migration | CI migration test fails; error spike after deploy | Expand-contract migrations only; roll back the deploy, forward-fix the schema | None if caught in CI |
| Clock skew between workers | `observed_at` from the database `now()`, not the worker clock | All timestamps and `next_check_at` computed in SQL | None |
| Domain verification record removed | Re-verify weekly | Grace 7 days, then pause recurring checks | "Verification lost" banner and email |

### Telling their outage from ours

1. **Control probes.** Before confirming any failure batch, the worker fetches two independent control endpoints (for example `https://www.google.com/generate_204` and `https://1.1.1.1/cdn-cgi/trace`). If either fails, the run is `inconclusive` and nothing is confirmed.
2. **Cross-site correlation.** If at least 30% of distinct monitored sites (minimum 3 sites) fail within a 5-minute window, trip the global circuit breaker: hold all new alerts for 10 minutes, check the Shopify status page (verify), and notify the operator.
3. **Per-site collapse.** If a site's homepage and the failing URL both fail, create one Critical `SITE.UNREACHABLE` issue instead of one per URL. More than 5 URL issues of the same code in 10 minutes also collapse into a parent issue.
4. **Recovery.** Issues clear by normal passing checks. Held alerts are discarded, not sent late, if the condition has already recovered.

### Idempotency design

- **Check runs:** `job_key = site_id:check_kind:subject_key:scheduled_bucket`. `check_runs.job_key` is unique, and writes use `ON CONFLICT DO NOTHING`. Results are keyed by `(job_key, attempt_no)`.
- **Issue changes:** inserts use the partial unique index on the dedupe key. State changes use compare-and-set: `UPDATE issues SET status = $new WHERE id = $id AND status = $expected`. Every change appends to `issue_events`, unique on `(issue_id, event_type, source_event_id)`.
- **Notification outbox:** a `notifications` row is inserted in the same transaction as the issue change, unique on `(issue_id, event_type, window_bucket, channel)`. A sender job claims rows with `SKIP LOCKED`. The Resend request carries an idempotency key equal to the notification id (verify that Resend supports an idempotency key header on email sends). The provider message id is stored.
- **Polar webhooks:** verify the signature, insert `webhook_events(event_id)` unique, process in one transaction, and apply only if the event timestamp is newer than `subscriptions.last_event_at`.
- **Queue:** a custom `jobs` table. Workers claim rows with `FOR UPDATE SKIP LOCKED` and set a lease (`locked_until = now() + 90 s`) for a job that normally takes under 20 seconds. Long jobs extend the lease. A job is marked `done` only after the database commit succeeds. An expired lease can run a job twice, so handlers must be idempotent. Finished jobs are kept 24 hours, then deleted.

### Retry, backoff and dead letters

Backoff is exponential with full jitter: `delay = random(0, min(cap, base * 2^attempt))`.

| Job class | Max attempts | Base | Cap | Then |
| --- | --- | --- | --- | --- |
| Page, image, redirect, sitemap fetch (infra errors only) | 5 | 15 s | 10 min | Job status `dead`, run marked `failed_infra` |
| Confirmation rechecks | Per confirmation policy | n/a | n/a | Outcome decided by policy, not retries |
| Email send | 6 | 30 s | 1 h | `failed` after 24 h; in-app notification remains |
| Polar webhook processing | 8 | 10 s | 30 min | Status `dead` plus operator alert; daily reconcile repairs state |
| Discovery (sitemap and products.json) | 3 | 1 min | 15 min | Site shows "Discovery failed" and retries next window |

- A job with `attempts` above 5 gets status `dead` automatically.
- Any `dead` job older than 15 minutes is a Warning to the operator. More than 50 `dead` jobs is a page.
- Dead jobs can be requeued from an operator-only admin screen after the cause is fixed.

### Rate limiting and backpressure

- **Per target:** 2 concurrent requests per site, 250 ms spacing, adaptive down on 429/503.
- **Per account:** manual "Scan now" limited to 5 per hour per site. Add-site and domain-verification attempts limited per organisation.
- **Queue health:** if P3 oldest age exceeds 30 minutes, stop enqueuing sweeps and coalesce into the next window. If P1 age exceeds 5 minutes, page the operator.
- **Coalescing:** if a job for the same key is already pending, drop the new one.
- **Shedding order:** P3, then P2, then P1. Never shed P0 or confirmations.
- **Kill switches (feature flags):** `alerts_paused`, `checks_paused`, `sweeps_paused`, and per-site `monitoring_paused`.

### Self-monitoring

- **Heartbeat.** Each dispatcher tick upserts `system_heartbeat('dispatcher', now())` and pings an external dead-man's switch (Healthchecks-style URL or [Sentry Crons](https://docs.sentry.io/product/crons/), verify). No ping within 3 minutes alerts the operator by email and a phone channel (Telegram or SMS).
- **Redundant trigger.** Primary tick: Vercel Cron every minute. Backup: Supabase `pg_cron` runs every 2 minutes and calls the dispatcher endpoint only if the heartbeat is older than 3 minutes. Claims use `SKIP LOCKED`, so a double tick is harmless.
- **Queue metrics.** Each minute run one SQL aggregate over `jobs` into `system_metrics`: queued count and oldest queued age per priority, running count, dead count.
- **Canary monitor.** Klyroo monitors its own fixture storefront (the mock store from the test plan) with known faults injected on a schedule. If the expected issue does not appear within its SLO, alert the operator.
- **Operator alerts** go to a separate channel from customer email, and the dead-man's switch is hosted outside Vercel and Supabase.

### Observability

- **Logs:** structured JSON (pino). Fields: `ts`, `level`, `msg`, `request_id`, `run_id`, `job_key`, `org_id`, `site_id`, `check_kind`, `resource_id`, `duration_ms`, `outcome`, `attempt`. Never log tokens, cookies, full email addresses or Polar payloads. Retention 14 days.
- **Metrics (90 days):**
  - `checks_total{kind,outcome}` and `check_latency_ms`
  - `queue_depth{priority}` and `queue_oldest_age_s{priority}`
  - `issues_created_total{severity}`
  - `alerts_sent_total{channel,status}`
  - `blocked_rate{site}`
  - `resend_errors_total` and `polar_webhook_lag_s`
  - `dispatcher_tick_gap_s`
- **Tracing:** one trace per job through OpenTelemetry (verify `@vercel/otel` fit), linking dispatcher, fetch, diff and notify spans.
- **Errors:** Sentry for server, client and edge, with release tracking and source maps. Alert on a new issue in production or an error rate spike after a deploy.
- **Dashboards:** one operator page showing queue age, tick gap, blocked rate, dead job count, alert latency p95, and SLO burn.

### Data integrity and backups

- **Constraints:** foreign keys, `CHECK` constraints on enums, unique indexes for dedupe keys, `NOT NULL` by default. Timestamps are `timestamptz` set by the database.
- **Migrations:** Supabase CLI, expand then contract, one destructive step per release, each tested on a restored copy in CI.
- **Backups:** Supabase Pro keeps [7 days of daily backups](https://supabase.com/docs/guides/platform/backups). The PITR add-on gives restore to the second with WAL backed up every 2 minutes, so worst-case RPO is 2 minutes. Retention options of 7, 14 or 28 days cost roughly $100, $200 or $400 per month (verify current pricing). Enabling PITR stops daily backups.
- **Recommendation:** private beta runs on daily backups plus a weekly encrypted `pg_dump` pushed to storage outside Supabase. Enable PITR 7-day when the first paying customer is live.
- **Targets:** RPO 24 hours in beta, 2 minutes with PITR. RTO 4 hours.
- **Restore drill:** restore the latest dump into a scratch project every quarter and run the smoke test.
- **Retention jobs:** `check_results` is partitioned monthly by `observed_at`. A scheduled job deletes rows past each organisation's plan retention in batches of 5,000, and drops whole partitions past 365 days. Finished `jobs` rows are deleted after 24 hours.

### Capacity plan

Assumptions per day: T2 sweep 1 page GET per URL. T0 watchlist 96 fetches per watchlist URL (95 beyond the sweep). Sitemap 96 conditional GETs times 4 files (index plus 3 children) per site. Images: 70% of URLs are products with 4 images each. Watchlisted products are checked every 6 hours (16 HEADs per day), all other products daily (4 HEADs per day). Redirects: 5% of URLs, 4 checks each. Confirmation rechecks add about 2%.

| Plan | URLs / sites / watchlist | Page GETs | T0 extra | Sitemap | Image HEADs | Redirects | Total per day | Average req/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Starter | 500 / 1 / 25 | 500 | 2,375 | 384 | 1,700 | 100 | about 5,100 | 0.06 |
| Growth | 5,000 / 3 / 100 | 5,000 | 9,500 | 1,152 | 15,200 | 1,000 | about 32,000 | 0.4 |
| Scale | 25,000 / 10 / 250 | 25,000 | 23,750 | 3,840 | 73,000 | 5,000 | about 131,000 | 1.5 |

- **Fleet scenarios:** 20 Starter plus 10 Growth is about 420,000 checks per day (5 req/s average). 100 Starter plus 50 Growth plus 10 Scale is about 3.4 million per day (39 req/s average, plan for 120 req/s peak).
- **Images are still the largest share** (about 56% of requests for a full Scale customer). Checking only watchlisted products every 6 hours, and all other products daily, saves on the order of 200,000 requests per day on a 25,000-URL site compared with checking every image every 6 hours. Further levers: every 48 hours on Starter, conditional HEAD with ETag.
- **Bandwidth:** page GETs abort after `</head>`. Assuming 100 KB per page, a full Scale customer pulls about 5 GB per day. Confirm how Vercel bills function egress and fetch traffic (verify) before launch.
- **Database writes:** the compact result policy (fails, first pass after fail, one pass per day) keeps `check_results` near 5% of raw volume. A full Scale customer writes about 7,000 result rows per day instead of 131,000.
- **Cost model (approximate, verify all prices):**

| Item | Assumption | Monthly |
| --- | --- | --- |
| Vercel Pro | 1 seat, Active CPU billed while code runs (waiting on I/O is not billed on [Fluid compute](https://vercel.com/docs/functions/configuring-functions/duration)) | about $20 plus usage |
| Function usage, lean launch | 420,000 checks per day x 30 x 40 ms CPU, about 140 CPU hours | about $15 to $25 |
| Function usage, fleet scenario | 3.4 million per day x 30 x 40 ms, about 1,100 CPU hours | about $120 to $200 |
| Supabase Pro | Base plus small compute | about $25 to $60 |
| Supabase PITR (7 days) | Optional from first paying customer | about $100 |
| Resend | Pro tier for volume | about $20 |
| Sentry | Team tier | about $26 |
| Uptime and dead-man's switch | Free tier | $0 |
| **Lean launch total** | | about $105 to $155, or $205 to $255 with PITR |

### Runbook stubs

#### 1. Checks are late or the queue is stalled

- **Trigger:** `queue_oldest_age_s` over 300 for P0/P1, or tick gap over 3 minutes.
- **Check:** operator dashboard, Vercel function errors, Supabase connection count, dead job count.
- **Mitigate:** pause sweeps (`sweeps_paused`), confirm the backup trigger is firing, redeploy the last good build, raise worker concurrency one step.
- **Recover:** let P0/P1 drain, resume sweeps, requeue dead jobs.
- **After:** record minutes of SLO budget used; add the root cause to the failure-mode table.

#### 2. Many false alerts at once

- **Trigger:** operator alert from the cross-site correlation breaker, or several customers report alerts at the same time.
- **Check:** control probes, Shopify status, `blocked_rate`, recent deploy.
- **Mitigate:** set `alerts_paused`; run the canary; if our egress is blocked or broken, fix or roll back.
- **Recover:** bulk-resolve affected issues with reason `false_positive_incident`; resume alerts; send a short customer note.
- **After:** blameless write-up; add a regression test with the captured responses.

#### 3. Alerts are not being delivered

- **Trigger:** outbox age over 5 minutes, or `alerts_sent_total{status="failed"}` spike.
- **Check:** Resend status and logs, quota headers, domain DNS (SPF, DKIM, DMARC), bounce and complaint rates.
- **Mitigate:** let the outbox retry; reduce send rate; Critical alerts first; if the domain is damaged, switch to the fallback sending domain.
- **Recover:** replay failed rows; confirm in-app notifications fired.
- **After:** review bounce handling and suppression list.

#### 4. The dispatcher is not ticking

- **Trigger:** dead-man's switch alert or heartbeat older than 3 minutes.
- **Check:** Vercel cron status and recent deployments, `pg_cron` backup job history.
- **Mitigate:** manually call the dispatcher endpoint with the internal secret; redeploy; confirm the backup trigger runs every 2 minutes.
- **Recover:** verify `next_check_at` backlog drains in priority order.
- **After:** if Vercel was at fault, evaluate moving the primary tick to `pg_cron`.

#### 5. Supabase degraded or a bad migration

- **Trigger:** database errors in Sentry, health check failing, failed migration in CI or production.
- **Check:** Supabase status, connection pool use, last migration applied.
- **Mitigate:** enable maintenance mode and `checks_paused`; roll back the app deploy; for data damage, restore from PITR to the minute before the change into a new project and cut over.
- **Recover:** resume checks with `alerts_paused` for one cycle so recovered state does not trigger false alerts, then re-enable.
- **After:** add the failing case to the migration test suite.
