## Engine implementation notes (A3)

Deviations, gaps and requests found while building `src/lib/engine`. The plan in `docs/plan/` was not edited.

### Contracts for other agents

| Item              | Detail                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outbox drain (A4) | `@/lib/notifications` may export `createOutboxDrain(db: EngineDb): OutboxDrain`. The tick calls `drain({limit, now})` after commit and records errors. Absent export means no drain.                                                                                                                                                                                                         |
| Alert rows        | One `alerts_outbox` row per channel (`email`, `in_app`). `dedupe_key = <issue_id>:<event>:<bucket>:<channel>`; the channel suffix is added because `dedupe_key` is unique on its own. `payload.event` is `created`, `reopened`, `severity_raised`, `escalated` or `resolved`. `kind` is the severity (`resolved` uses `info`). A4 applies `notification_prefs` (for example Info email off). |
| New to Open       | The engine promotes New to Open after 24 h in the tick. A4 may call `engineDb.markIssueOpen` after the first send.                                                                                                                                                                                                                                                                           |
| Raw `fetch` ban   | ESLint now rejects `fetch(`, `undici`, `http`, `https` and `http2` in `src/` outside `src/lib/fetcher`. A real exception needs `// eslint-disable-next-line no-restricted-syntax -- reason` (see `src/lib/engine/dispatch.ts`). Resend or Polar REST calls should use their SDKs or a justified disable.                                                                                     |

### Conflicts and decisions

- **PRS-02 vs 04-engine.md:** the test plan says Warning "left sitemap"; the engine spec says Info `PRS.SITEMAP_ONLY_MISSING` with no alert. Implemented the engine spec (Info).
- **Issue type enum:** `issues.issue_type` has six values and no condition code column. The code lives in `evidence.code`; `SITE.*` codes map to `url_broken`. The fingerprint is `<code>|<subject>`, where SEO subjects are `<path>#<field>` and image subjects are `<path>#<image path>`. A bare SEO field name (as written in 04-engine.md) would collide across resources.
- **Retries:** `fail_job` has fixed backoff (30 s, 2 min, 10 min) and `max_attempts = 4`. 06-reliability.md asks for jittered exponential backoff with 5 attempts. `backoffDelaySeconds` exists as a pure function but the SQL is authoritative until the data layer changes.
- **Confirmation job keys:** `enqueue_confirmation(check, attempt_no)` dedupes on `check:confirm:N`, and finished jobs live 24 h, so a repeat failure inside a day would never get a confirmation job. The engine passes `minute_bucket * 10 + attempt` as `attempt_no`.
- **Challenge pages served with 200:** `classifyResponse` only treats 403 plus markers as blocked. The engine adds `looksLikeChallenge` for 2xx bodies (SEO-10).
- **Pass gap:** `recordPass` does not enforce `RESOLVE_PASS_GAP_MIN`. The engine checks `issues.updated_at` before counting a Critical pass.
- **New issues and auto-resolve:** the DB lifecycle has no New to Resolved transition, so the engine opens a New issue before counting its first pass.
- **SEO issues** resolve automatically only when the condition clears (noindex removed, canonical back on-domain). Other SEO changes wait for the merchant, because the new snapshot becomes the baseline.
- **Plan cap:** `selectMonitored` (pure) follows 04-engine.md ordering. The SQL `app.apply_url_cap` ranks by watchlist then `updated_at` and is per site, not pooled across the organisation. Discovery calls the SQL function.
- **HTML parsing:** `htmlparser2` is not installed, so SEO extraction uses bounded regexes over `<head>`. Swap in the streaming parser if the dependency is added.

### Not implemented (open)

- Global (cross-site) breaker is DONE (`src/lib/engine/canary.ts`: control probes, trip at 60% of 5+ sites, 10 min hold). The per-site `SITE.UNREACHABLE` collapse is done (`breaker.ts`: at least 3 URL checks and at least 50% of the site's URL checks failing with 5xx or timeouts inside the burst window). `shouldCollapse` (more than 5 same-code issues) is still not wired. The control-probe canary is an injected `deps.canary` hook with no default probes.
- Site states `degraded` and `needs_attention` from blocked rate (needs a column or table).
- `/collections.json` is now ingested. Still open: conditional requests (ETag) for sitemaps and images, and the random sample of 20 URLs after a sitemap anomaly.
- Merchant ignore rules by scope (code site-wide, field) and "mark expected" for redirects beyond writing a new `redirect_snapshots` row. An ignored issue that clears stays Ignored (the DB forbids Ignored to Resolved).
- A blocked confirmation attempt is not re-enqueued; the regular schedule retries.
- Dead-man's switch ping is DONE (`HEARTBEAT_URL`).
- Vercel specifics to verify: the self-call origin for worker fan-out may sit behind deployment protection (verify bypass header), and the cron `Authorization` header format (verify).

### Hobby limits and discovery (A15)

Worker `maxDuration = 60`, claims stop at 25 s, unstarted jobs are returned at 50 s; `JOBS_PER_WORKER` 150; tick drains at most 100 emails; optional tick jobs skip after 30 s. `vercel.json` pins `hnd1`. Discovery: `startFirstScan` creates the sitemap check and products job; products pages chain to `/collections.json`; blocked or empty feeds mean sitemap-only mode (`system_flags.discovery.<site_id>`). The D7 URL cap is pooled per organisation in `app.apply_url_cap`.
