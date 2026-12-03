## Monitoring engine

The engine is a set of small, idempotent jobs that fetch public storefront URLs, normalise the response, compare it with the last stored snapshot, and open or update a deduplicated issue only after a failure is confirmed.

### Pipeline

1. **Discover.** Read robots.txt, sitemap index and child sitemaps, and `/products.json`. Upsert resources.
2. **Schedule.** Each resource and check kind has a `next_check_at`. The dispatcher turns due rows into jobs in the `jobs` table by tier and priority. Workers claim jobs with `FOR UPDATE SKIP LOCKED`.
3. **Fetch.** A single hardened HTTP client (SSRF guard, redirect control, body caps) performs the request.
4. **Classify.** The response becomes one outcome: `pass`, `fail`, `blocked`, `locked` or `inconclusive`.
5. **Confirm.** A fail is re-checked per the confirmation policy before it can become an issue.
6. **Diff.** Compare with the last accepted snapshot (SEO fields, URL set, redirect chain).
7. **Upsert issue.** Insert or update by dedupe key. Emit an event only on a state change.
8. **Alert decision.** The notification layer reads issue events from an outbox (see Notifications).

### Shared HTTP client rules

| Rule | Value |
| --- | --- |
| Scheme | HTTPS only. An `http://` request is allowed only to verify the http to https redirect. |
| Headers | `User-Agent: KlyrooWatch/1.0 (+https://watch.useklyroo.com/bot)`, `Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.5`, `Accept-Encoding: gzip, br`, `Accept-Language: en`. No cookies, no JavaScript execution. |
| Timeouts | Connect 5 s, response headers 10 s, total 15 s for pages, 8 s for image HEAD, 20 s for sitemaps. |
| Body caps | Pages: stream and abort after `</head>` plus 8 KB, hard cap 1 MB. Sitemaps: 50 MB decompressed, 50,000 URLs per file (the sitemap protocol limit). Decompression ratio over 100:1 aborts. |
| Redirects | Followed manually. Max 5 hops. Warn at more than 2 hops. Each hop is re-validated by the SSRF guard. |
| Redirect allowlist | A hop is fetched only if its host is the verified domain (apex or www variant), the store's `*.myshopify.com` host, or `cdn.shopify.com` for images. Any other host is recorded as the destination but not fetched. |
| Loop detection | Keep a set of normalised URLs (lowercase host, no fragment, trailing slash kept). A repeat means `LOOP`. |
| Concurrency | At most 2 in flight per site, at least 250 ms between request starts. On 429 or 503 halve concurrency, honour `Retry-After`, restore after 10 clean minutes. |
| Caching | No cache-busting query strings (they change canonical and redirect behaviour). Allow for CDN staleness through the confirmation window. |
| Geo and market redirects | Shopify Markets may redirect by IP. The first scan stores our egress view as the baseline, and all later comparisons use that baseline. |

### Check specifications

#### URL (broken URL)

- **Inputs:** resource URL from the sitemap, expected status 200, site config.
- **Request:** GET, headers only unless the SEO extraction is due on the same fetch. Page fetches serve URL and SEO together, so one request feeds both.
- **Fail:** final status 404, 410 or 5xx; timeout; DNS or TLS error; redirect loop; chain over 5 hops. A 200 whose title matches `/404|page not found/i` is a Warning "possible soft 404".
- **Not a URL fail:** a 3xx to a new path (handled by RDR), 401, 403, 429 or a challenge page (see Blocking), the password page.
- **Sitemap cross-check:** a 404 for a URL still in the sitemap is a URL issue. A 404 for a URL that has left the sitemap is a PRS issue.

#### IMG (missing or broken image)

- **Inputs:** `images[].src` and position from `/products.json`; otherwise `og:image` and JSON-LD `Product.image` from the page. First 5 images per product.
- **Request:** HEAD. If 403, 405, 501 or no `Content-Type`, fall back to GET with `Range: bytes=0-1023`. Never download a full image.
- **Pass:** 2xx or 206, `Content-Type: image/*`, length over 100 bytes when known.
- **Fail:** 404, 410, 403 after fallback, non-image content type, empty body, timeout. A product with zero images is `IMG.NONE`.
- **Cache:** send a conditional HEAD (`If-None-Match`, `If-Modified-Since`) when the last pass stored an ETag or Last-Modified.
- **Allowlist:** `cdn.shopify.com` and `<verified-domain>/cdn/` are fetched for IMG only.

#### PRS (presence)

- **Inputs:** sitemap URL sets per child sitemap, `/products.json` set, merchant watchlist.
- **Request:** conditional GET (`If-None-Match`, `If-Modified-Since`) of the index and each child, gzip accepted. Shopify exposes product, collection, page and blog child sitemaps from `/sitemap.xml`.
- **Diff:** a URL missing from two consecutive successful fetches at least 15 minutes apart becomes a candidate. The candidate is then verified by GET of the URL itself.
  - 404 or 410 confirms `PRS.GONE`.
  - 200 means the page is live but left the sitemap. Record Info `PRS.SITEMAP_ONLY_MISSING` (possible noindex or SEO-hidden product). No alert.
- **Circuit breaker:** if more than max(20, 10%) of a child sitemap vanishes in one diff, or a child returns empty, non-XML or 5xx, treat the fetch as suspect. Create no PRS issues. Raise one Warning `PRS.SITEMAP_ANOMALY` and verify a random sample of 20 URLs.
- **New URLs:** appearing URLs are Info events for the digest only.
- **Watchlist:** a resource flagged `must_stay_live` is checked every 15 minutes. Its disappearance is Critical. Caps: Starter 25, Growth 100, Scale 250. After the first scan, suggest candidates: products linked from the homepage and the first 20 items of the main collections.

#### RDR (redirect)

- **Inputs:** baseline chain captured at first scan, merchant "expected redirects" (CSV or form, old path to destination), and retired URLs (paths that left the sitemap, tracked for 90 days).
- **Request:** GET, manual follow, record the chain as `[(url, status, location)]`.
- **Findings:**
  - Destination ends in 404 or 5xx: `RDR.DEST_404`.
  - Loop: `RDR.LOOP`. Chain over 3 hops: `RDR.CHAIN` (configurable).
  - Destination differs from expected or baseline: `RDR.DEST_CHANGED`.
  - Irrelevant destination: old `/products/*` landing on `/`, `/collections/all` or another collection, or handle token similarity (Jaccard) under 0.3. Advisory `RDR.IRRELEVANT`.
  - Off-domain destination not on the allowlist: recorded, not followed, Warning with a flag.
- **Merchant control:** "Mark expected" replaces the baseline and resolves the issue.

#### SEO (metadata)

- **Inputs:** `<head>` of product, collection and home pages.
- **Parser:** `htmlparser2` in streaming mode over `<head>` only. A full DOM parser is not needed and would cost memory.
- **Fields:** `<title>` (first), `meta[name=description]` (first, name matched case-insensitively), `link[rel~=canonical]` href, `meta[name=robots]` and `meta[name=googlebot]`, and the `X-Robots-Tag` response header.
- **Normalisation:**
  - Decode HTML entities, normalise Unicode to NFC, strip zero-width characters.
  - Collapse `\s+` to one space and trim.
  - Do not lowercase title or description. A casing-only change is Info `SEO.CASE_ONLY`.
  - Canonical: resolve against the final URL, drop fragment and default port, lowercase host. Keep path and query.
  - Robots: lowercase, split on comma, trim, sort, dedupe into a token set.
  - Values over 2 KB are truncated for display; the hash covers the full value.
- **Content hash:** SHA-256 of canonical JSON `{"v":1,"title","description","canonical","robots","xrobots"}` with fixed key order.
- **Volatility:** if a field changed in 3 or more of the last 5 snapshots, mark it `volatile`, demote to Info and prompt the merchant to ignore the field.
- **Confirmation:** re-fetch after 10 minutes. Both fetches must agree on the new value. Disagreement increments a flap counter and records no change (guards against A/B tests and stale CDN variants).

### Blocking, password and bot protection

| Signal | Classification | Behaviour |
| --- | --- | --- |
| 200 with password form (`action="/password"`), final path `/password`, or 302 to `/password` | `locked` | Pause URL, IMG, SEO issue creation for the site. One Warning `SITE.LOCKED` "Storefront is password protected". Sitemap checks also pause. |
| 429 | `blocked` | Honour `Retry-After`, halve concurrency, re-enqueue with delay. Not a failure. |
| 403 with challenge markers (`cf-mitigated: challenge`, "Just a moment", `/cdn-cgi/challenge-platform`, Shopify bot check page) | `blocked` | Same as 429. Counted in `blocked_rate`. |
| More than 20% of a run's requests `blocked` | Site state `degraded` | Show "Our checks are being limited" on the site, email once with options (contact support, Static IPs later). Create no content issues from that run. |
| 3 consecutive runs `blocked` | Site state `needs_attention` | In-app and email notice. Monitoring continues at reduced rate. |
| 5xx with `Retry-After` or a maintenance page | `inconclusive` | Retry per confirmation policy. |

Rule: a `blocked`, `locked` or `inconclusive` response never creates a content issue.

### Products.json handling

- Paginate `/products.json?limit=250&page=N` until an empty page. A 25,000-product store needs about 100 requests, spread across the discovery window with the per-site limiter.
- Fallback to sitemap-only mode when `/products.json` returns 404, 401 or HTML, or returns an empty list while the sitemap has products. Titles come from page `<title>`. Images come from `og:image` and JSON-LD.
- Also read `/collections.json` when exposed. Missing files never fail the scan.

### Confirmation policy

| Severity of the finding | Transient (timeout, DNS, TLS, 5xx) | Deterministic (404, 410, content change) |
| --- | --- | --- |
| Critical (watchlist or important set) | 3 failed attempts: first, +60 s, +4 min | 2 failed attempts: first, +60 s (±15 s jitter) |
| Warning | 2 failed attempts 10 min apart | 2 failed attempts 10 min apart |
| Info | 2 observations 10 min apart (SEO) or one run (sitemap digest items) | Same |

Confirmed means the final attempt matched the first. Before confirming any batch, the reliability layer runs the canary check (control URLs and cross-site correlation) and marks the run `inconclusive` if the failure looks like our network or a platform-wide event.

### Change detection and snapshots

- Snapshots store the normalised field values, hash, observed time and run id.
- A new snapshot row is written only when the hash changes, plus one heartbeat snapshot per resource per 7 days.
- Passing results update `resources.last_checked_at` and `last_outcome` in place. Full `check_results` rows are stored for fails, blocked and the first pass after a fail, plus one pass per resource per day. This cuts row volume by roughly 95%.
- The sitemap URL set is stored per child sitemap as a sorted array with a hash, and diffed against the previous accepted set.
- History retention follows the plan: 30, 90 or 365 days.

### Issue creation and deduplication

- **Dedupe key:** `site_id | check_kind | subject_key | condition_code`. `subject_key` is the normalised resource path, image path, or SEO field name.
- A partial unique index on open issues (`status in ('new','open','acknowledged')`) enforces one open issue per key.
- A repeat detection updates `last_detected_at`, `occurrences` and the evidence payload. It emits no event.
- **Storm collapse:** more than 5 open issues of the same condition code for one site within 10 minutes collapse into one site-wide parent issue with a child count, for example `SITE.UNREACHABLE`.

Condition codes: `URL.404`, `URL.5XX`, `URL.TIMEOUT`, `URL.LOOP`, `URL.CHAIN`, `URL.SOFT_404`, `IMG.MISSING`, `IMG.NONE`, `PRS.GONE`, `PRS.SITEMAP_ANOMALY`, `RDR.DEST_404`, `RDR.LOOP`, `RDR.CHAIN`, `RDR.DEST_CHANGED`, `RDR.IRRELEVANT`, `SEO.TITLE`, `SEO.DESC`, `SEO.CANONICAL`, `SEO.ROBOTS`, `SITE.LOCKED`, `SITE.UNREACHABLE`.

### Severity rules

"Important" means watchlist, homepage, or collections linked from the homepage navigation. Merchants can override severity per condition code in settings.

| Condition | Important | Other resources |
| --- | --- | --- |
| `URL.404`, `URL.5XX`, `URL.TIMEOUT`, `URL.LOOP` | Critical | Warning |
| `PRS.GONE` | Critical | Warning |
| `PRS.SITEMAP_ANOMALY` | Warning | Warning |
| `IMG.MISSING` primary image | Critical | Warning |
| `IMG.MISSING` secondary image | Warning | Info |
| `IMG.NONE` | Critical | Warning |
| `RDR.DEST_404`, `RDR.LOOP` | Critical | Warning |
| `RDR.DEST_CHANGED`, `RDR.CHAIN`, `RDR.IRRELEVANT` | Warning | Info |
| `SEO.ROBOTS` gains `noindex`, or canonical goes off-domain | Critical | Warning |
| `SEO.TITLE`, `SEO.DESC`, `SEO.CANONICAL` | Warning | Info |
| `SEO.CASE_ONLY`, new URL in sitemap | Info | Info |
| `SITE.LOCKED` | Warning | n/a |
| `SITE.UNREACHABLE` | Critical | n/a |

Note: secondary-image severity on non-important resources is Info, a deliberate narrowing of brief D6.

### Issue lifecycle

Grace periods: SEO changes wait for a second matching fetch (10 min). Sitemap absence waits for two successful fetches (at least 15 min apart). A resolved issue that reappears within 30 days reopens the same row.

| From | Trigger | Guard | To | Side effects |
| --- | --- | --- | --- | --- |
| (none) | Confirmed detection | No open issue with the dedupe key; no matching ignore rule | New | Emit `issue.created`; write outbox rows |
| (none) | Confirmed detection | Matching ignore rule | Ignored | No event; recorded for history |
| New | First alert dispatched, or 24 h elapsed, or merchant opens it | None | Open | None |
| New, Open | Merchant acknowledges | None | Acknowledged | Suppress further alerts for this issue; keep checking |
| New, Open, Acknowledged | 2 consecutive passing checks at least 10 min apart (Critical) or 1 passing run (Warning, Info) | Condition code no longer detected | Resolved | Emit `issue.resolved`; set `resolved_at`, `resolved_by = system` |
| New, Open, Acknowledged | Merchant marks resolved | None | Resolved | `resolved_by = user`. The next failing check reopens it. |
| Resolved | Same dedupe key confirmed again | Within 30 days of `resolved_at` | Open | `reopen_count + 1`; emit `issue.reopened` (alert cooldown 1 h) |
| Resolved | Same dedupe key confirmed again | More than 30 days after `resolved_at` | New (new row) | Link to previous issue via `previous_issue_id` |
| New, Open, Acknowledged | Merchant ignores (this issue, this code on this resource, this code site-wide, or an SEO field) | Optional `ignore_until` | Ignored | Rule stored for rule scopes; alerts stop; excluded from health score |
| Ignored | Merchant un-ignores, or `ignore_until` passes | Condition still present | Open | Emit one alert |
| Ignored | Condition clears | Issue-scoped ignore | Resolved | `was_ignored = true` |
| Open | Reopened 3 or more times within 24 h | None | Open (flapping) | Flag `flapping`; limit alerts to 1 per 6 h |

Critical issues unresolved for 24 h emit `issue.escalated` (reminder), at most 3 times.

### Health score

The score is `100 − penalty`, floored at 0, with every contribution visible to the merchant.

- **Base points:** Critical 15, Warning 4, Info 0.
- **Importance multiplier:** 2 for important resources, 1 for others.
- **Per condition code:** sort issues by points descending. The first counts at 100%, each further issue at 25%. Cap per code: 30 points for Critical codes, 12 for Warning codes.
- **Status weights:** Acknowledged counts 50%. Ignored and Resolved count 0.
- **Staleness:** if the last fully successful scan is older than 2 times its interval, show "Score may be out of date" instead of a number.
- **Coverage:** display "checked in last 24 h" as a percentage next to the score.
- **Explainer:** the UI lists each contributor, for example "−30 Critical: 3 product pages return 404", and shows the change since yesterday.

### Scheduling tiers and priority

| Tier | Set | Checks | Interval | Priority |
| --- | --- | --- | --- | --- |
| Confirmation | Rechecks queued by the confirmation policy | Any | +60 s to +10 min | P0 |
| T0 critical | Watchlist, homepage, nav collections | URL + SEO on one fetch, PRS verify | 15 min | P0 |
| T1 sitemap | Index and child sitemaps | PRS diff | 15 min (Starter 60 min) | P1 |
| T3 images | Images of watchlisted products (6 h); images of all other products (24 h) | IMG | 6 h and 24 h | P2 |
| T4 redirects | Expected and retired URL lists | RDR | 6 h | P2 |
| T2 sweep | All monitored URLs | URL + SEO on one fetch | 24 h | P3 |

- Each check has `next_check_at = last_scheduled + interval + jitter`. Jitter is `hash(resource_id) mod interval`, so load spreads across the whole window and avoids top-of-hour spikes.
- The dispatcher enqueues due rows into the `jobs` table (a custom queue claimed with `FOR UPDATE SKIP LOCKED`, ordered by priority then `run_at`), round-robin across sites with at most 20 jobs per site per tick. Finished jobs are kept 24 hours, then deleted.
- Load is shed in order P3, P2, P1. P0 is never shed.

### Plan limit enforcement

- **Unit:** one monitored URL per resource with monitoring enabled. Images and redirect checks do not count. The cap is pooled across the organisation's sites.
- **Caps:** Starter 500, Growth 5,000, Scale 25,000 URLs. Sites 1, 3, 10. Watchlist 25, 100, 250.
- **When enforced:** at discovery, not at check time. Resources beyond the cap are stored with `monitoring_status = 'over_limit'`, visible but unchecked.
- **Selection order when the catalog exceeds the cap:** watchlist, homepage, nav collections, merchant-pinned resources, then by sitemap `lastmod` descending. Merchants can pin and exclude.
- **Race safety:** slot assignment runs in a transaction that locks the organisation row (`SELECT ... FOR UPDATE`).
- **Source of truth:** `org_entitlements`, written only by verified Polar webhooks. The dispatcher joins it on every claim.
- **Downgrade:** 7-day grace with a banner, then the lowest-priority resources become `over_limit`. Data is kept, not deleted.
- **Upgrade:** `over_limit` resources return to the schedule at the next discovery pass, or immediately through a "Rescan" action.

### Engine constants

Every tunable value lives in one config module and can be overridden per environment. The test plan references these names.

| Name | Default | Meaning |
| --- | --- | --- |
| CONFIRM_DELAY_S | 60 | Delay before the second attempt for a Critical deterministic finding (plus or minus 15 s jitter) |
| CONFIRM_THIRD_ATTEMPT_S | 240 | Time after the first attempt of the third attempt for a Critical transient finding |
| CONFIRM_DELAY_LOW_MIN | 10 | Minutes between attempts for Warning and Info findings |
| SEO_GRACE_MIN | 10 | Minutes before the second SEO fetch that must agree on a changed value |
| SITEMAP_RECHECK_MIN | 15 | Minimum minutes between the two sitemap fetches that must both lack a URL |
| SITEMAP_VANISH_RATIO | 0.10 | Share of a child sitemap vanishing at once that trips the anomaly breaker |
| SITEMAP_VANISH_MIN | 20 | Minimum URL count for that breaker (the larger of ratio and count applies) |
| RESOLVE_PASSES | 2 | Consecutive passing checks to auto-resolve a Critical issue. Warning and Info use 1. |
| RESOLVE_PASS_GAP_MIN | 10 | Minimum minutes between those passing checks |
| REOPEN_WINDOW_D | 30 | Days within which a resolved issue reopens instead of creating a new row |
| ALERT_COOLDOWN_H | 24 | Hours between reminder alerts for the same unresolved Critical issue |
| ESCALATION_MAX | 3 | Maximum reminders per issue |
| REOPEN_ALERT_COOLDOWN_H | 1 | Hours before another "reappeared" alert for the same issue |
| FLAP_REOPEN_COUNT | 3 | Reopens within 24 h that mark an issue as flapping |
| FLAP_ALERT_INTERVAL_H | 6 | Minimum hours between alerts for a flapping issue |
| NEW_TO_OPEN_H | 24 | Hours after which a New issue becomes Open automatically |
| MASS_FAILURE_RATIO | 0.3 | Share of distinct sites failing within the window that trips the global breaker (minimum 3 sites) |
| MASS_FAILURE_WINDOW_MIN | 5 | Window for that correlation |
| MASS_FAILURE_HOLD_MIN | 10 | Minutes new alerts are held once the breaker trips |
| BURST_THRESHOLD | 5 | Open issues of one condition code on one site within the burst window that collapse into one parent issue |
| BURST_WINDOW_MIN | 10 | Window for that collapse |
| VERIFY_LAPSE_DAYS | 7 | Grace days after domain verification re-check fails before recurring checks pause |
| BLOCKED_DEGRADED_RATIO | 0.20 | Share of a run's requests blocked that sets the site to degraded |
| BLOCKED_RUNS_ATTENTION | 3 | Consecutive blocked runs that set the site to needs attention |
| VOLATILE_CHANGES | 3 | Changes within the window that mark an SEO field volatile |
| VOLATILE_WINDOW | 5 | Number of recent snapshots examined for volatility |
| MAX_REDIRECT_HOPS | 5 | Hops after which a chain fails |
| RDR_CHAIN_WARN_HOPS | 3 | Hops above which a redirect chain is reported |
| PER_SITE_CONCURRENCY | 2 | Maximum requests in flight per site |
| REQUEST_SPACING_MS | 250 | Minimum milliseconds between request starts per site |
| CONCURRENCY_RESTORE_MIN | 10 | Clean minutes before reduced concurrency is restored |
| TIMEOUT_CONNECT_S | 5 | Connect timeout |
| TIMEOUT_HEADERS_S | 10 | Time to response headers |
| TIMEOUT_PAGE_S | 15 | Total time for a page fetch |
| TIMEOUT_IMAGE_S | 8 | Total time for an image HEAD |
| TIMEOUT_SITEMAP_S | 20 | Total time for a sitemap fetch |
| PAGE_BODY_CAP_BYTES | 1,000,000 | Hard cap on a page body |
| HEAD_ABORT_EXTRA_BYTES | 8,192 | Bytes read after `</head>` before aborting |
| SITEMAP_MAX_BYTES | 52,428,800 | Decompressed size cap for one sitemap file |
| SITEMAP_MAX_URLS | 50,000 | URL cap per sitemap file |
| DECOMPRESS_RATIO_MAX | 100 | Compression ratio that aborts a download |
| IMAGES_PER_PRODUCT | 5 | Images checked per product |
| IMG_WATCHLIST_INTERVAL_H | 6 | Image check interval for watchlisted products |
| IMG_DEFAULT_INTERVAL_H | 24 | Image check interval for all other products |
| T0_INTERVAL_MIN | 15 | Interval for the critical tier |
| SITEMAP_INTERVAL_MIN | 15 | Sitemap diff interval (Starter plan: 60) |
| RDR_INTERVAL_H | 6 | Redirect check interval |
| SWEEP_INTERVAL_H | 24 | Full URL sweep interval |
| RETIRED_URL_DAYS | 90 | Days a retired URL stays in redirect tracking |
| OVER_LIMIT_GRACE_D | 7 | Days of grace after a plan downgrade |
| DISPATCH_MAX_JOBS_PER_SITE | 20 | Jobs enqueued per site per dispatcher tick |
| JOB_LEASE_S | 90 | Lease on a claimed job before it can be requeued |
| JOB_RETENTION_H | 24 | Hours finished jobs are kept |
| SCORE_BASE_CRITICAL | 15 | Health score points for a Critical issue |
| SCORE_BASE_WARNING | 4 | Health score points for a Warning issue |
| SCORE_IMPORTANT_MULT | 2 | Multiplier for important resources |
| SCORE_EXTRA_ISSUE_WEIGHT | 0.25 | Weight of each further issue of the same condition code |
| SCORE_ACK_WEIGHT | 0.5 | Weight of an Acknowledged issue |
| SCORE_CAP_CRITICAL_CODE | 30 | Maximum points from one Critical condition code |
| SCORE_CAP_WARNING_CODE | 12 | Maximum points from one Warning condition code |
| SCORE_STALE_FACTOR | 2 | Multiples of the scan interval after which the score is marked out of date |
