## Architecture

Klyroo Watch runs as one Next.js modular monolith on Vercel, with Postgres on Supabase acting as both the system of record and the job queue. A Vercel Cron tick enqueues due checks every minute, and short-lived worker invocations drain the queue politely, one storefront at a time.

### Platform limits that shape the design

Verified against Vercel and Supabase docs on 3 Dec 2026.

| Constraint | Verified fact | Design consequence |
| --- | --- | --- |
| Cron frequency | [Hobby is limited to once per day with ±59 min precision; Pro and Enterprise allow once per minute with per-minute precision; 100 cron jobs per project](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) | Vercel Pro is required from day one. We use 1 cron job (the tick) plus 1 optional daily job. |
| Cron lifecycle | The same page calls Cron Jobs a legacy feature that will migrate to Schedules | All scheduling lives behind one route, `/api/internal/tick`. Moving to Schedules is a config change, not a rewrite. |
| Function duration | [With Fluid compute: 300 s default; Pro maximum 800 s; 1,800 s extended maximum in beta](https://vercel.com/docs/functions/limitations) | Workers set `maxDuration = 300` and stop claiming new jobs at 240 s. No job may need more than 30 s. |
| Memory | Default 2 GB / 1 vCPU; Pro maximum 4 GB | Default 2 GB is enough; the fetcher streams and caps bodies at 1 MB. |
| File descriptors | [1,024 shared across concurrent executions, runtime included](https://vercel.com/docs/functions/limitations) | Cap outbound sockets at 20 per instance and the Postgres pool at 5 per instance. |
| Egress IPs | [Default outbound IPs are dynamic and unpublished. Static IPs cost $100/month per project on Pro, are shared (a pair per region, up to three regions), and apply to Functions but not Routing Middleware](https://vercel.com/docs/networking/static-ips) | Not needed for v1. Revisit if Shopify or CDN bot protection challenges our shared egress; static IPs would also let merchants allowlist us. |
| Queue option | [Supabase Queues is a pgmq-based queue with exactly-once delivery inside a visibility window](https://supabase.com/docs/guides/queues); the page does not state plan availability or GA status (verify) | We use our own `jobs` table with `FOR UPDATE SKIP LOCKED`. pgmq cannot express per-site concurrency caps or delayed confirmation retries as cleanly. |

Plan implications: Vercel Pro is mandatory. Supabase needs a plan with daily backups and enough database size for the retention figures in the data section. Static IPs are an optional $100/month add-on, not a launch requirement.

### Components

| Component | Runs on | Responsibility |
| --- | --- | --- |
| Web app | Vercel (Next.js App Router, Server Components, Server Actions) | Auth pages, dashboard, issues, settings, billing UI. Reads and writes through the user-scoped Supabase client, so RLS applies. |
| Tick route `/api/internal/tick` | Vercel Function, called by Vercel Cron every minute | Calls `enqueue_due_checks()`, drains `alerts_outbox`, writes a heartbeat row, and fans out worker invocations. Protected by `CRON_SECRET` bearer check (verify header format in the Vercel cron docs). |
| Worker route `/api/internal/worker` | Vercel Function, `maxDuration = 300` | Claims jobs, runs the fetcher, runs the change detector, writes results. Protected by an internal token. |
| Fetcher with SSRF guard | Library inside the worker | The only code allowed to make outbound HTTP requests to monitored sites. Resolves DNS, blocks private ranges, validates every redirect hop, enforces timeouts and body caps. |
| Change detector and issue engine | Library inside the worker | Pure functions: previous state plus new observation produce events. Then upserts issues and enqueues alerts. |
| Job queue and state | Supabase Postgres | Tables `checks`, `jobs`, `site_throttle`, `check_results`, `issues`, `alerts_outbox`. SQL functions `enqueue_due_checks()` and `claim_jobs()`. |
| Auth | Supabase Auth | Email and password plus magic link. JWT `sub` feeds RLS. |
| Backup scheduler | Supabase `pg_cron` | Retention sweeps, partition creation, and a backup tick through `pg_net` if the Vercel cron misses a minute (verify `pg_net` availability on the chosen plan). |
| Email | Resend | Alert and summary delivery. Bounce and complaint webhooks feed suppression. |
| Billing | Polar | Checkout and subscription events. Entitlements change only inside the verified webhook handler. |
| Errors and tracing | Sentry | Server, client and worker errors, with `site_id` and `job_id` tags. Never log page bodies or secrets. |

Region: pin all Functions to the Supabase region, for example `lhr1` for a London database, because workers make many small database round trips. Fetch latency to Shopify storefronts is similar from any major region.

### Scheduled check, end to end

1. Vercel Cron calls `/api/internal/tick` each minute. The route takes `pg_try_advisory_xact_lock` so overlapping ticks do nothing.
2. `enqueue_due_checks(limit 5000)` selects `checks` where `enabled`, `next_due_at <= now()`, the site is `verified` and the org entitlement allows it. It inserts jobs with `ON CONFLICT (dedupe_key) DO NOTHING`, then moves `next_due_at` forward by the interval plus up to 10% jitter.
3. The tick computes `W = min(10, ceil(queued_jobs / 400))` and starts W worker invocations with `after()` so the cron response returns quickly.
4. Each worker calls `claim_jobs(batch 25, worker_id)`. The function reclaims expired leases, honours the per-site cap (2 running jobs per site, 1 for suspect sites), orders by priority then `run_after`, and sets `locked_until = now() + 60 s`.
5. For each job the worker reserves a politeness slot: one `UPDATE site_throttle SET next_allowed_at = greatest(now(), next_allowed_at) + 250 ms ... RETURNING` gives the time it may fire. It sleeps until that time.
6. The fetcher requests the URL with a 10 s timeout, 1 MB body cap and at most 5 redirect hops, re-validating the destination at every hop.
7. The change detector compares the observation with the stored state. A first failure is marked `suspect`, and a confirmation job is enqueued with `run_after = now() + 60 s`. A second failure confirms the issue.
8. Results are written. OK results only update the `checks` summary columns and a daily rollup. Failures, transitions and metadata changes insert full rows.
9. Issue upsert uses the fingerprint unique index. A new issue, a reopened issue or a severity increase also inserts an `alerts_outbox` row with a cooldown-bucket dedupe key, in the same transaction.
10. The next tick drains `alerts_outbox` in batches grouped per organisation and sends through Resend with an idempotency key equal to the outbox `dedupe_key` (verify Resend's idempotency header support). Delivery status is written back.
11. The worker marks the job `done`. On an error it sets `attempts + 1` and a backoff `run_after` (30 s, 2 min, 10 min). After `max_attempts` (4) the job becomes `dead`, Sentry gets an event and the tick heartbeat reports it.

### Idempotency keys

| Operation | Key | Guarantee |
| --- | --- | --- |
| Job enqueue | `dedupe_key = check_id : floor(epoch / interval)` unique on `jobs` | A re-run or overlapping tick never double-enqueues |
| Confirmation job | `check_id : confirm : attempt_no` | Exactly one confirmation per failed attempt |
| Check result | unique `(job_id, attempt)` | A retried worker cannot insert a second result |
| Issue upsert | unique `(site_id, fingerprint)` where status in New, Open, Acknowledged | One open issue per problem; repeat detections update `last_detected_at` |
| Alert | `issue_id : event : cooldown_bucket` unique on `alerts_outbox` | No duplicate email for the same event inside the cooldown |
| Polar webhook | Polar event id in `webhook_events` primary key | Replays are acknowledged and ignored |

### Politeness and concurrency control

- **Per site:** at most 2 concurrent jobs and one request per 250 ms by default. A site on the Starter plan can be tightened to 1 concurrent and 500 ms.
- **Backoff:** a 429 or 503 sets `next_allowed_at` to the `Retry-After` value (default 60 s) and increments `site_throttle.penalty`, which doubles the spacing up to 4 s. The penalty drops by one after 10 consecutive healthy responses.
- **Shared image hosts:** image checks key the throttle on the image hostname. `cdn.shopify.com` has a high global cap (20 requests per second across all sites) so one tenant cannot starve another.
- **Global kill switch:** the `monitoring.enabled` flag stops claiming jobs within one claim cycle.
- **Throughput check:** one site at 2 concurrent and 250 ms spacing reaches about 4 requests per second, so a 25,000-URL daily sweep takes about 1.7 hours. The 15-minute watchlist (up to 200 URLs) takes about 50 seconds.

### Job sizing

| Job type | Work in one job | Typical duration | Hard cap |
| --- | --- | --- | --- |
| URL check | 1 request, optional redirect chain | 0.3–2 s | 30 s |
| Image check (one product) | Up to 10 HEAD requests (GET with Range 0–1023 as fallback), sequential | 0.5–5 s | 30 s |
| SEO snapshot | 1 request, parse head only | 0.5–2 s | 30 s |
| Sitemap diff | 1 child sitemap (up to 50,000 URLs, streamed) | 2–10 s | 60 s |
| Discovery (`/products.json` page) | 1 page of 250 products | 1–3 s | 30 s |

Large sites are never one big job. A sweep is thousands of small jobs, so a function timeout loses at most one lease, which expires and is reclaimed.

### Database access from Vercel

- User-facing reads and writes go through `supabase-js` with the user session, so RLS is the authorisation layer.
- Workers and the tick use a direct Postgres connection through the Supabase transaction pooler as a least-privilege `engine` role, pool size 5 per instance. Details of roles are in the data section.
- Realtime is optional in v1. If used for in-app notifications, it relies on the same RLS policies.

### Diagram spec

Nodes (id, label, group):

| id | label | group |
| --- | --- | --- |
| n1 | Merchant browser | Client |
| n2 | Next.js app (UI, Server Actions) | Vercel |
| n3 | Tick route (cron, every minute) | Vercel |
| n4 | Worker route (claim, fetch, detect) | Vercel |
| n5 | Fetcher with SSRF guard | Vercel |
| n6 | Change detector and issue engine | Vercel |
| n7 | Postgres: checks, jobs, results, issues | Supabase |
| n8 | Supabase Auth | Supabase |
| n9 | pg_cron: retention and backup tick | Supabase |
| n10 | alerts_outbox | Supabase |
| n11 | Resend | External |
| n12 | Polar | External |
| n13 | Merchant storefront (public) | External |
| n14 | Sentry | External |

Edges (from, to, label):

| from | to | label |
| --- | --- | --- |
| n1 | n2 | HTTPS, session cookie |
| n2 | n8 | Sign-in, JWT |
| n2 | n7 | RLS-scoped queries |
| n3 | n7 | enqueue due checks |
| n9 | n3 | backup tick (verify pg_net) |
| n3 | n4 | fan out W workers |
| n4 | n7 | claim jobs, SKIP LOCKED |
| n4 | n5 | run job |
| n5 | n13 | GET/HEAD, public only |
| n5 | n6 | observation |
| n6 | n7 | results, issue upsert |
| n6 | n10 | enqueue alert |
| n10 | n11 | drain and send |
| n12 | n2 | signed webhooks |
| n4 | n14 | errors, tags |
