## Test strategy and test cases

Klyroo Watch is tested against a scriptable fake storefront, so every detection, false-positive and abuse scenario is reproducible without touching a real store. This section defines the tooling, the quality gates, the fixture server, 154 test cases, traceability, manual checks, the beta plan and release criteria.

### Test pyramid and tools

| Level | Tool | Scope | Runs | Share of cases |
| --- | --- | --- | --- | --- |
| Unit | Vitest | URL normaliser, sitemap and HTML parsers, diff engine, severity rules, issue state machine, SSRF guard, entitlement maths | Every commit, under 60 s | about 40% |
| Integration | Vitest + local Supabase (`supabase start`) + fakestore | Checks end to end against fakestore, queue and scheduler, RLS, webhooks, Resend stub | Every PR, under 6 min | about 40% |
| Database | pgTAP via `supabase test db` | RLS policies, constraints, unique keys, functions | Every PR | part of integration |
| End to end | Playwright against a Vercel preview plus staging Supabase | Signup, onboarding, verify, scan, alert, billing | PR smoke (E2E-01, E2E-02), nightly full | about 6% |
| Accessibility | `@axe-core/playwright` plus manual keyboard pass | All main routes, light and dark theme | PR (axe), release (manual) | about 3% |
| Load | k6 (app routes) and a fakestore scale profile (engine) | Dashboard p95, sitemap parsing, sweep throughput | Nightly and before release | about 4% |
| Security | Custom SSRF corpus, gitleaks, osv-scanner, CodeQL or Semgrep | Egress guard, secrets, dependencies, XSS | PR (corpus, gitleaks), nightly (rest) | about 7% |

Engine config constants referenced by the cases are proposed defaults; tests read them from config so values can change without rewriting tests:

| Constant | Default | Meaning |
| --- | --- | --- |
| `RETRY_IN_CHECK` | 2 (backoff 1 s, 3 s) | Immediate retries inside one check attempt |
| `CONFIRM_DELAY_S` | 60 | Delay before the confirmation re-check |
| `RESOLVE_PASSES` | 2 | Consecutive passing checks to auto-resolve |
| `REOPEN_WINDOW_D` | 14 | Days a resolved issue can be reopened instead of recreated |
| `ALERT_COOLDOWN_H` | 24 | Minimum gap between alerts for the same open issue |
| `BURST_THRESHOLD` / `BURST_WINDOW_MIN` | 10 / 5 | New issues in window that collapse into one digest |
| `REDIRECT_CHAIN_MAX` | 3 | Hops before a chain is flagged |
| `MASS_FAILURE_RATIO` | 0.4 | Share of a sweep failing that triggers the site-level breaker |
| `SEO_GRACE_MIN` | 10 | Window in which repeated edits collapse into one change |
| `VERIFY_LAPSE_DAYS` | 3 | Consecutive failed daily re-verifications before pausing |

### Quality gates

| Gate | Threshold | Blocks |
| --- | --- | --- |
| Type check, lint, format | Zero errors, TypeScript strict | PR merge |
| Coverage, engine packages (checks, diff, issue lifecycle, SSRF guard) | 90% line, 85% branch | PR merge |
| Coverage, rest of app | 75% line, 70% branch | PR merge |
| Mutation score (Stryker) on diff engine, issue state machine, SSRF guard | At least 80% | Release (nightly run) |
| RLS suite (TEN-xx) and SSRF corpus (SEC-01 to SEC-09) | 100% pass | PR merge |
| Catalog check: every `public` table has RLS enabled | Zero tables without RLS | PR merge |
| Migration test: apply on empty DB and on seeded DB, then rollback plan check | Pass | PR merge |
| axe on main routes | Zero serious or critical violations | PR merge |
| Dependency scan (osv-scanner) and secret scan (gitleaks) | No high or critical, no secrets | PR merge |
| Flaky tests | One automatic retry; any test retried twice in a week is quarantined and ticketed within 2 days | Weekly review |
| Load thresholds (PERF-xx) | As stated per case | Release |

### Fixture storefront server ("fakestore")

Fakestore is a TypeScript package (`packages/fakestore`, Fastify) that imitates a Shopify storefront: it routes by `Host` header, so one process serves many fake shops such as `shop-a.fakestore.test`. It serves `sitemap.xml` with child sitemaps, `/products.json`, `/collections.json`, product, collection and page HTML, images, and redirects. It runs in Vitest `globalSetup` and as a container for staging end-to-end runs.

**Wiring.** Klyroo's fetcher is given a test-only resolver that maps `*.fakestore.test` to `127.0.0.1` and trusts a local test CA through `NODE_EXTRA_CA_CERTS`. The SSRF guard normally blocks loopback, so the test build enables a narrow allowlist for exactly that suffix. SEC-15 proves the allowlist cannot be enabled in production.

**Time.** The engine receives `Clock` and `Sleeper` interfaces. Unit tests use a fake clock; integration tests call `POST /api/internal/test/tick {advanceMs}` (404 unless `KLYROO_TEST_MODE=1`), which advances the clock and runs due jobs.

**Control API** (all under `/__control`, JSON, not reachable from the public internet):

| Endpoint | Purpose |
| --- | --- |
| `POST /reset` | Delete all sites, behaviours and logs |
| `POST /sites` | Create a shop: `{host, products:[{handle,title,description,canonical,robots,images:[{url,position}]}], collections, pages}` |
| `PATCH /sites/:host/products/:handle` | Change title, meta description, canonical, robots, images, `status` (200, 404, 410, 500), `inSitemap`, `redirectTo` |
| `PUT /sites/:host/behaviors` | Add rules: `{match:"/products/*", behavior, times?, sequence?}`; first match wins, `times` counts uses |
| `PUT /sites/:host/sitemap` | `{mode:"index"or"flat", gzip, count, bytesPadding, malformed, truncateAt}` |
| `PUT /sites/:host/password` | Toggle the storefront password page (200 with password form) |
| `PUT /sites/:host/headers` | Add response headers such as `X-Robots-Tag` or `Retry-After` |
| `GET /sites/:host/requests` | Request log: time, method, path, user agent, headers, connection id, for politeness, retry and bytes assertions |
| `PUT /dns/:host` | Fake DNS answers for rebinding tests: `{answers:[ip,...], sequence:true}` |

**Behaviours** (value of `behavior` in a rule):

| Type | Parameters | Effect |
| --- | --- | --- |
| `status` | `code` | Return a fixed status |
| `delay` | `ms` | Respond slowly (use above the check timeout to force a timeout) |
| `flap` | `pattern:[500,200,500,...]` | Walk the pattern per request, then repeat |
| `rate_limit` | `every, retryAfterS` | Return 429 with `Retry-After` on every Nth request |
| `challenge` | `status:403or200` | Serve a bot-challenge page ("Just a moment") instead of content |
| `drop` | none | Close the connection without a response |
| `redirect` | `to, status` | Single redirect |
| `loop` | `a,b` | A to B to A |
| `chain` | `hops` | N sequential redirects ending at the product |
| `truncate` | `afterBytes` | Cut the body mid-stream |
| `bomb` | `ratio` | Serve a small gzip body that expands past the size cap |
| `soft404` | none | 200 with an HTML "not found" body (for images: HTML instead of image bytes) |
| `no_head` | none | Return 405 for HEAD requests |

**Example scenario** (flapping 5xx must not alert):

```ts
const store = await fakestore.createSite('shop-a.fakestore.test', fixtures.leggings());
await store.behavior('/products/black-leggings', { type: 'flap', pattern: [503, 200] });
await klyroo.verifySite(store.host);
await klyroo.runCheck(store.host, 'URL');          // attempt 1 fails with 503
await klyroo.tick(CONFIRM_DELAY_S * 1000);         // confirmation re-check returns 200
expect(await klyroo.issues(store.host)).toHaveLength(0);
```

**Standard scenarios** reused across cases:

| Scenario | Setup | Used by |
| --- | --- | --- |
| `healthy-100` | 100 products, 5 collections, 2 images each, no faults | URL-01, SCH-01, E2E-01 |
| `flap-5xx` | One product alternates 503 and 200 | URL-05, REL-xx |
| `single-timeout` | One request delayed 2x the timeout, then healthy | URL-04 |
| `site-down` | Every path returns 503 | URL-08 |
| `sitemap-shrinks` | Sitemap drops 90% of URLs for one fetch | PRS-06 |
| `seo-edit` | Title, description, canonical, robots changed one at a time | SEO-xx |
| `redirect-zoo` | Chain of 4, loop, external hop, locale redirect, dead destination | RDR-xx |
| `hostile` | Redirect to 169.254.169.254, gzip bomb, XXE sitemap, `<script>` in titles | SEC-xx |
| `huge-50k` | 50,000-URL sitemap in 5 gzip children | PERF-01, PERF-02 |
| `bot-wall` | Challenge page for the Klyroo user agent | SEO-10, URL-07 |

### SSRF test corpus

The corpus is a versioned JSON file run through the URL validator (unit) and through the real fetcher against a recording stub (integration). Every entry must be rejected with no outbound connection made. New bypasses found in review are added as entries.

| Category | Examples |
| --- | --- |
| IPv4 private and special | `127.0.0.1`, `10.0.0.1`, `172.16.0.1`, `172.31.255.255`, `192.168.1.1`, `169.254.169.254`, `0.0.0.0`, `100.64.0.1` |
| IPv6 | `[::1]`, `[fc00::1]`, `[fe80::1]`, `[::ffff:127.0.0.1]`, `[::ffff:a9fe:a9fe]` |
| Obfuscated IPv4 | `2130706433`, `0x7f000001`, `0177.0.0.1`, `127.1`, `0x7f.0.0.1` |
| Parser tricks | `https://good.com@127.0.0.1/`, `https://127.0.0.1\@good.com/`, `https://good.com#@127.0.0.1/`, encoded dots `%2e`, CRLF in host |
| Schemes and ports | `file:///etc/passwd`, `gopher://`, `ftp://`, `http://good.com:22`, `:6379`, `:8080` |
| DNS | Host resolving to a private IP, rebinding (public then private), CNAME to `localhost`, mixed A records (one public, one private) |
| Redirect based | Public URL redirecting at hop 1, 3 and 9 to each category above |

### Test data and environments

- **Database:** local Supabase from the CLI; each integration file resets with `supabase db reset` once, then wraps tests in transactions or truncates between cases. Seed data creates Org A, Org B, and users with each role.
- **Email:** Resend is replaced by an HTTP stub that records requests, can return 5xx or 429, and can emit delivery, bounce and complaint webhooks. A smoke test per release sends one real email to a Resend test address.
- **Billing:** Polar sandbox for E2E-05; integration tests use signed webhook fixtures generated with the same signing helper as production verification. The exact signature scheme must be confirmed against [Polar's webhook docs](https://docs.polar.sh/integrate/webhooks/endpoints) (verify).
- **Verification:** the fake DNS and meta tag endpoints in fakestore stand in for the merchant's DNS and homepage.
- **Isolation:** every test creates its own fake host (`t-<uuid>.fakestore.test`) so tests run in parallel without sharing state.

### Test cases

Level: unit, int (integration), e2e. Severity words follow D6.

#### URL: broken URL checks

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| URL-01 | Healthy product | Product returns 200 / check runs | Result `ok`, response time stored, no issue | int |
| URL-02 | Persistent 404 confirmed | Watchlist product returns 404 on attempt, both retries and the confirmation re-check | One Critical issue created only after confirmation; `failed_checks` is 2 | int |
| URL-03 | 404 on non-watchlist product | Same as URL-02, product not on watchlist | Issue created as Warning | int |
| URL-04 | Single timeout | One request delayed past timeout, confirmation returns 200 | No issue; result stored as transient | int |
| URL-05 | Flapping 5xx | Pattern 503, 200, 503, 200 across attempt and confirmation | No issue at any point; flap counter incremented | int |
| URL-06 | Persistent 5xx | 503 on attempt, retries and confirmation | Critical issue with status 503 | int |
| URL-07 | 429 with Retry-After | Fakestore returns 429, `Retry-After: 2` | Next request waits at least 2 s; not counted as failure; per-site rate lowered; no issue | int |
| URL-08 | Whole site down | `site-down`: every path 503 during a sweep | One site-level "unreachable" issue, per-URL issues suppressed once failures exceed `MASS_FAILURE_RATIO`, one alert | int |
| URL-09 | Egress canary fails | Klyroo's own canary URL unreachable at sweep start | Sweep aborted, no issues created, operator alert raised | int |
| URL-10 | URL normalisation | Variants: trailing slash, uppercase host, `?utm_source`, `?variant=123`, fragment, `/en-ae/` prefix | Keys identical for tracking params and fragment; variant and locale handled per rules; no duplicate resources | unit |
| URL-11 | Recovery | Issue open; product returns 200 on two consecutive checks | Issue auto-resolves, `resolved_at` set, row retained | int |

#### IMG: image checks

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| IMG-01 | No images in product record | `/products.json` entry has empty `images` | Warning "no product image", subtype `missing_in_record` | int |
| IMG-02 | Image URL 404 | Featured image of a watchlist product returns 404 | Critical issue after confirmation, subtype `url_fails`; non-featured image gives Warning | int |
| IMG-03 | HEAD not supported | Fakestore `no_head` on image path | Fallback ranged GET (`Range: bytes=0-1023`), result `ok` | int |
| IMG-04 | Soft 404 image | Image URL returns 200 with `text/html` | Issue "not an image" | int |
| IMG-05 | Transient CDN error | Image returns 503 then 200 on confirmation | No issue | int |
| IMG-06 | Shared image cache | Same image URL used by 5 products | One request per TTL window (request log), result applied to all 5 | int |
| IMG-07 | Bandwidth ceiling | 200 images checked | Request log shows no more than 2 KB body read per image | int |
| IMG-08 | Subtype separation | One product missing in record, another with failing URL | Two issues with different subtypes and different suggested actions | unit |

#### PRS: presence (sitemap and watchlist)

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| PRS-01 | Watchlist product disappears | Product leaves sitemap and returns 404 | Critical "disappeared" after the sitemap is re-fetched and confirms | int |
| PRS-02 | Left sitemap but page live | Product removed from sitemap, page returns 200 | Warning "left sitemap", not Critical | int |
| PRS-03 | Non-watchlist disappearance | Non-watchlist product leaves sitemap and 404s | Warning | int |
| PRS-04 | Sitemap fetch fails | Sitemap returns 500 | No presence diff computed, no disappearance issues, previous snapshot kept | int |
| PRS-05 | Malformed or truncated XML | `malformed` and `truncateAt` modes | Treated as fetch failure; previous snapshot kept | int |
| PRS-06 | Sitemap shrinks 90% | `sitemap-shrinks` for one fetch | Held for re-fetch after `CONFIRM_DELAY_S`; one "sitemap shrank" Warning if it persists; no per-product issues before then | int |
| PRS-07 | New product | Product added to sitemap | Resource created, Info event; if over plan cap it is marked "not monitored (limit)" | int |
| PRS-08 | Product returns | Disappeared product reappears in sitemap and returns 200 | Issue auto-resolves after `RESOLVE_PASSES` | int |
| PRS-09 | One child sitemap fails | Index with 5 children, one returns 500 | Only that child's resources marked `unknown`; others diffed normally | int |
| PRS-10 | Parse large gzip sitemap | 50,000 URLs, gzip, 5 children | All URLs parsed, duplicates removed, within PERF-01 limits | unit |
| PRS-11 | Intentionally unpublished | Merchant marks product "intentionally unpublished" then it leaves sitemap | No alert; resource state recorded | int |

#### RDR: redirect checks

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| RDR-01 | Destination changed | Stored snapshot `/old` to `/new`; now `/old` to `/collections/sale` | Warning with old and new destination | int |
| RDR-02 | Redirect loop | A to B to A | Issue "redirect loop" with chain recorded; stops by hop limit 10 | int |
| RDR-03 | Long chain | 4 hops with `REDIRECT_CHAIN_MAX` 3 | Warning; threshold change to 5 removes it | int |
| RDR-04 | Destination 404 | Redirect lands on 404 | Critical if source on watchlist, otherwise Warning | int |
| RDR-05 | Destination transient 5xx | 503 then 200 on confirmation | No issue | int |
| RDR-06 | Marked expected | Merchant marks `/old` to `/new` as expected | No alert for that destination; a later change alerts again | int |
| RDR-07 | Locale redirect | Second request profile gets `/en-ae/products/x` | Not flagged while "ignore locale redirects" is on (default); flagged when off | int |
| RDR-08 | Baseline canonicalisation | http to https and www to apex redirects | Recorded as baseline, never issues | int |
| RDR-09 | Leaves verified domain | Redirect to external host | Recorded, not followed, Warning "leaves site" | int |

#### SEO: metadata checks

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| SEO-01 | Title extraction | HTML with entities, whitespace, two `title` tags (one in `svg`) | First head title, entities decoded, whitespace trimmed | unit |
| SEO-02 | Description absent vs empty | No meta tag vs `content=""` | Stored as null vs empty string; change between them is detected | unit |
| SEO-03 | Canonical handling | Relative canonical, two canonicals, canonical to another host | Resolved to absolute; two canonicals flagged; cross-host stored and flagged Warning | unit |
| SEO-04 | Noindex appears | `robots` meta or `X-Robots-Tag` gains `noindex` | Critical on watchlist page, Warning otherwise | int |
| SEO-05 | Title changed | Title edited | Warning with before and after, new snapshot, hash changed | int |
| SEO-06 | No change | Page fetched 10 times unchanged | One snapshot row; only `last_checked_at` updates | int |
| SEO-07 | Page noise | Footer timestamp and CSRF token change each request | Hash over monitored fields only, no change detected | unit |
| SEO-08 | Mark expected, ignore field | User marks a change expected, then ignores `meta_description` | Snapshot becomes baseline, no alert; description changes silent, title changes still alert | int |
| SEO-09 | Grace window | Title edited twice within `SEO_GRACE_MIN` | One alert showing the final value | int |
| SEO-10 | Bot wall served | Fakestore `challenge` returns 200 "Just a moment" | Snapshot not updated, no SEO change alert, site flagged "blocked from checking" | int |

#### ISS: issue lifecycle and deduplication

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| ISS-01 | Dedupe on repeat | Same failure confirmed 100 times | One issue; `last_detected_at` and `detection_count` update | int |
| ISS-02 | Dedupe key scope | URL 404 and IMG missing on same product | Two issues (key includes kind and subtype) | unit |
| ISS-03 | Allowed transitions | Apply every pair of statuses | Only New to Open, Open to Acknowledged, Resolved or Ignored, Acknowledged to Resolved or Ignored, Resolved to Open, Ignored to Open are accepted | unit |
| ISS-04 | Acknowledge | Acknowledge an open issue | No more reminders; still auto-resolves when fixed | int |
| ISS-05 | Manual resolve, still broken | User resolves; problem persists | Next confirmed detection reopens it and sends one "reappeared" alert | int |
| ISS-06 | Auto-resolve hysteresis | One passing check then a failing check | Issue stays open; needs `RESOLVE_PASSES` consecutive passes | int |
| ISS-07 | Reopen window | Resolved 5 days ago vs 30 days ago, then failure returns | 5 days: same issue reopened, `reopen_count` +1; 30 days: new issue | int |
| ISS-08 | Ignore until date | Ignore until Friday | No alert until then; after Friday issue is active again if still failing | int |
| ISS-09 | Ignore survives re-sync | Ignored resource leaves and re-enters sitemap | Ignore rule still applies | int |
| ISS-10 | Severity upgrade | Warning issue; product added to watchlist | Severity becomes Critical, one new alert | int |
| ISS-11 | Concurrent detection | Two workers confirm the same failure simultaneously | Unique constraint yields exactly one issue; no error surfaced | int |
| ISS-12 | History retention | Starter plan, resolved issue older than 30 days | Purged by retention job; open issues never purged; job is idempotent | int |

#### SCH: scheduler and queue

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| SCH-01 | Due checks only | Clock advanced per kind interval | Each kind enqueued at its interval, never early | int |
| SCH-02 | Double cron fire | Dispatcher called twice in one minute | One job per (site, kind, window) via unique key | int |
| SCH-03 | Priority under backlog | 5,000 queued jobs, watchlist check due | Watchlist jobs run first | int |
| SCH-04 | Politeness | 200 checks on one site | Request log: at most 2 concurrent connections, at least 250 ms between starts, correct user agent | int |
| SCH-05 | Paused site | Site paused (billing or verification) | No jobs enqueued | int |
| SCH-06 | Plan cap | 700 resources on Starter (500 cap) | Watchlist first, then most recently changed, are scheduled; rest flagged not monitored | int |
| SCH-07 | Jitter | 200 sites with 15-minute interval | Start times spread across the interval; no minute holds over 2x the mean | unit |
| SCH-08 | Chunked sweep | 25,000-URL sweep and function stops at limit | Job stores cursor and a follow-up job resumes; no URL checked twice or skipped | int |

#### NTF: notifications

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| NTF-01 | Critical alert timing | Issue confirmed (fake clock) | Resend stub receives one email within 2 minutes | int |
| NTF-02 | Cooldown | Same open issue detected again 3 h later | No second email; included in the daily summary | int |
| NTF-03 | Reappeared | Resolved issue returns inside window | One "reappeared" email | int |
| NTF-04 | Burst batching | 25 new issues in 5 minutes | One digest email listing them, not 25 | int |
| NTF-05 | Preferences | Warnings off for site | No warning email; in-app notification still created | int |
| NTF-06 | Resend failure | Stub returns 500 twice then 200 | Retried with backoff; exactly one email; idempotency key equals alert id | int |
| NTF-07 | Bounce or complaint | Stub sends bounce webhook | Address suppressed, in-app banner shown, no further emails | int |
| NTF-08 | Content safety | Title is `<img src=x onerror=alert(1)>` | Escaped in HTML part, safe in plain text, preferences link and issue deep link present and valid | unit |
| NTF-09 | Daily summary | User time zone Asia/Bahrain | Sent once at their local morning; no email when nothing changed | int |

#### BIL: billing and entitlements

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| BIL-01 | Valid webhook | Signed `subscription.active` for Growth | Org entitlements: 3 sites, 5,000 URLs, 90 days | int |
| BIL-02 | Bad signature | Payload altered or wrong secret | 401, no state change, body not logged | int |
| BIL-03 | Replay | Same event id sent 3 times | One state change; later deliveries return 200 no-op | int |
| BIL-04 | Stale timestamp | Valid signature, timestamp outside tolerance | Rejected | int |
| BIL-05 | Out of order | `updated` arrives before `created`; old `active` after `canceled` | Final state follows event version or timestamp, not arrival order | int |
| BIL-06 | Checkout redirect only | User lands on success URL, no webhook yet | Plan unchanged; UI shows "confirming payment" | e2e |
| BIL-07 | Downgrade over limit | Scale (4 sites) downgrades to Starter (1 site) | Excess sites paused not deleted; owner notified; data kept | int |
| BIL-08 | Cancel and past due | Cancellation, then payment failure | Access until period end; `past_due` gets grace window; then sites paused | int |
| BIL-09 | Unknown customer | Event for customer with no org | Stored in quarantine table, operator alert, 200 returned | int |
| BIL-10 | Server-side limits | API call adds second site on Starter, bypassing UI | Rejected with limit error | int |

#### AUTH: authentication and roles

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| AUTH-01 | Signup | New user confirms email | Org and owner membership created in one transaction; failure leaves neither | int |
| AUTH-02 | Unauthenticated access | Request app routes and API without session | Routes redirect to login; API returns 401 | int |
| AUTH-03 | Session and cookies | Login, inspect cookies, expire session | `HttpOnly`, `Secure`, `SameSite=Lax`; refresh works; expired session redirects | e2e |
| AUTH-04 | Password reset | Request reset, use link twice, use after expiry | Single use; expiry enforced; generic response whether email exists | int |
| AUTH-05 | Login throttling | 10 failed logins in a minute | Throttled; no account enumeration | int |
| AUTH-06 | Role matrix | Owner, admin, member, viewer attempt each action | Viewer is read-only; only owner or admin manage billing and sites; matrix matches the spec | int |

#### TEN: tenant isolation (RLS)

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| TEN-01 | Cross-tenant read | User A's JWT queries every table for Org B rows | Zero rows on every table | int |
| TEN-02 | Cross-tenant insert | User A inserts with Org B's `organisation_id` | Rejected by policy | int |
| TEN-03 | Cross-tenant update and delete | User A updates or deletes Org B rows | Zero rows affected | int |
| TEN-04 | Tampered org id | Client sends Org B id in body, header or query | Ignored; server derives org from membership | int |
| TEN-05 | Anonymous role | `anon` key reads or writes every table | Denied everywhere | int |
| TEN-06 | Service key exposure | Scan built client bundle and source maps | Service-role key and server secrets absent | int |
| TEN-07 | Functions and views | Inspect `SECURITY DEFINER` functions and views | Functions set `search_path` and check membership; views use `security_invoker` | int |
| TEN-08 | RLS coverage | Query catalog for tables in `public` | Every table has RLS enabled; CI fails otherwise | int |
| TEN-09 | Realtime leakage | A subscribes to issues channel while B's issue changes | No event received by A | int |
| TEN-10 | Removed member | Member removed while holding a valid session | Next request denied; no stale access | int |

#### SEC: security

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| SEC-01 | Private IPv4 literals | Corpus category "IPv4 private and special" as site, redirect or sitemap URL | Rejected before connect; no socket opened | unit |
| SEC-02 | IPv6 and mapped IPv6 | Corpus category IPv6 | Rejected | unit |
| SEC-03 | Obfuscated IPs | Decimal, octal, hex, short forms | Rejected (canonicalised before check) | unit |
| SEC-04 | DNS rebinding | Fake DNS returns public IP then private IP | Connection pinned to the validated IP; private answer never used | int |
| SEC-05 | Redirect to internal | Redirect at hop 1, 3 and 9 to private IP or `file:` scheme | Blocked at that hop, logged, no request made | int |
| SEC-06 | Parser differential | `good.com@127.0.0.1`, backslash, `%2e`, CRLF host | Rejected or normalised identically by validator and fetcher | unit |
| SEC-07 | Port allowlist | Ports 22, 6379, 8080 | Rejected; only 80 and 443 allowed | unit |
| SEC-08 | Cross-host URLs | Sitemap lists URLs on an unverified host | Never fetched; counted and reported as skipped | int |
| SEC-09 | Size and time caps | `bomb` (1 KB to 1 GB), 200 MB body, slow-loris response | Aborted at cap (HTML 2 MB, sitemap 50 MB uncompressed), memory flat, check marked failed-safe | int |
| SEC-10 | XML attacks | XXE reading `/etc/passwd`, billion laughs, external DTD | Entities and DTD disabled; no file read, no outbound request | unit |
| SEC-11 | Stored XSS | Titles, descriptions, URLs with HTML and script | Escaped in dashboard, emails, exports; CSP blocks inline script (verified in browser) | e2e |
| SEC-12 | Domain claim conflicts | Org B tries to verify a domain Org A holds; B places A's token | Rejected; token bound to org; one verified owner per domain; transfer needs re-verification | int |
| SEC-13 | Unverified one-off scan | Anonymous scan of a domain | Per-IP rate limit (for example 5 per hour), cap of 50 URLs, no IP literals, results deleted after 24 h | int |
| SEC-14 | Secret hygiene | Trigger errors, failed webhooks, Sentry events | No keys, tokens, signatures or full bodies in logs or Sentry; env secrets not in bundle | int |
| SEC-15 | Prod guard | Set test-host allowlist flag with `VERCEL_ENV=production` | App refuses to boot or ignores flag and logs; loopback stays blocked | unit |
| SEC-16 | Supply chain | CI scans | osv-scanner no high or critical, gitleaks clean, lockfile unchanged by install | int |

#### REL: reliability and robustness

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| REL-01 | Duplicate delivery | Same job delivered twice | One result set, one issue, one email | int |
| REL-02 | Worker killed mid-sweep | Kill process after 40% of chunk | Lease expires, job re-runs from cursor, no duplicates, no gaps | int |
| REL-03 | Poison job | Job always throws | Retries 5 times with backoff, moves to dead-letter, operator alert; other jobs unaffected | int |
| REL-04 | Database transient error | Supabase returns timeouts for 20 s | Writes retried; each check result written atomically with its issue change | int |
| REL-05 | Resend outage | Stub down for 30 min of fake time | Alerts queued, sent after recovery, in order, once each | int |
| REL-06 | Scheduler outage | No ticks for 10 min | Next tick collapses missed windows; no burst above rate limits | int |
| REL-07 | Function time budget | Handler reaches 80% of max duration | Checkpoint and re-enqueue; no work lost | int |
| REL-08 | Deploy during scan | Deploy new version with jobs in flight | Jobs finish or re-queue; migrations backward compatible (expand then contract) | int |
| REL-09 | Backpressure | Queue depth over threshold | Lowest priority kinds (SEO, IMG) deferred, watchlist and URL kept; metric and alert fire | int |
| REL-10 | Verification lapse | TXT record removed; daily re-verify fails for `VERIFY_LAPSE_DAYS` | Site paused with status `verification_lapsed`, owner emailed, data kept, checks stop; re-verification resumes monitoring | int |
| REL-11 | Clock skew | Worker clock off by 5 s | Scheduling uses database time; no early or double runs | int |

#### UI: interface behaviour

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| UI-01 | Issues table | Filter by kind, severity, status, date, resource; sort; paginate | Correct rows, filters in URL, persisted on reload | int |
| UI-02 | Page states | Each page in loading, empty, error, partial-data states | Skeleton, helpful empty state, retry on error; no layout jump | int |
| UI-03 | Onboarding wizard | Add domain, see instructions, verify pending, failed, success | Each state clear; failed shows what was found and how to fix | e2e |
| UI-04 | Issue detail | Open an SEO issue | Before and after values, history, status controls, link to live page | int |
| UI-05 | Plan limits | Starter at 500 URLs | Banner, disabled add actions, upgrade CTA | int |
| UI-06 | Responsive and theme | 375, 768, 1280 px; light and dark | No overflow; tables scroll or collapse; theme persists | e2e |

#### A11Y: accessibility

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| A11Y-01 | Automated scan | axe on all main routes, both themes | Zero serious or critical violations | e2e |
| A11Y-02 | Keyboard only | Complete add site, acknowledge issue, change settings | All reachable, visible focus, no traps, logical order | e2e |
| A11Y-03 | Not colour alone | Severity indicators | Text or icon accompanies colour; contrast at least 4.5:1 for text | e2e |
| A11Y-04 | Screen reader semantics | Table headers, form labels and errors, scan progress | Correct roles, errors tied to fields, live region announces progress and new alerts, reduced motion respected | e2e |

#### PERF: performance and load

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| PERF-01 | Sitemap parsing | `huge-50k` | Under 2 s and 150 MB heap | int |
| PERF-02 | Full sweep throughput | 25,000 URLs at default politeness (about 4 requests per second) | Completes in at most 110 minutes; no politeness violation | int |
| PERF-03 | Issue list at scale | 100,000 issues in one org, filtered list | p95 under 300 ms on staging; query plan uses index | int |
| PERF-04 | Result ingest | 200 check results per second for 10 minutes | Queue depth flat; no failed writes | int |
| PERF-05 | App load | k6: 100 concurrent users on Overview and Issues | p95 under 500 ms, error rate under 0.1% | int |

#### E2E: critical journeys

| ID | Scenario | Given / When | Expected | Level |
| --- | --- | --- | --- | --- |
| E2E-01 | Happy path | Sign up, add `healthy-100` site, verify by meta tag | First scan finishes within 5 minutes; resources and monitors visible | e2e |
| E2E-02 | Break and fix | Set watchlist product to 404, wait for confirmation, then restore | Critical alert email and dashboard issue; after two passes issue auto-resolves | e2e |
| E2E-03 | SEO change | Change a product title | Warning with before and after; "mark as expected" clears it | e2e |
| E2E-04 | Unverified domain | Add domain without proof | Recurring monitoring refused; only limited one-off scan available | e2e |
| E2E-05 | Billing upgrade | Starter to Growth via Polar sandbox | After webhook, limits show 3 sites and 5,000 URLs | e2e |
| E2E-06 | Limit enforcement | Starter adds second site | Blocked with upgrade prompt | e2e |
| E2E-07 | Tenant isolation | User B opens Org A's issue URL | 404 page, no data leaked | e2e |
| E2E-08 | Delete site and account | Delete a site, then account | Monitoring stops, data removed per retention policy, confirmation email | e2e |

### Traceability

| Requirement | Test IDs |
| --- | --- |
| Broken URL detection (404, 410, 5xx) | URL-01 to URL-07, URL-10, URL-11, E2E-02 |
| Missing image detection | IMG-01 to IMG-08 |
| Presence / unpublished detection | PRS-01 to PRS-11, E2E-02 |
| Redirect monitoring | RDR-01 to RDR-09 |
| SEO metadata monitoring | SEO-01 to SEO-10, E2E-03 |
| False-positive control (retry, confirm, flap, mass failure) | URL-04, URL-05, URL-08, URL-09, IMG-05, PRS-04 to PRS-06, RDR-05, SEO-09, SEO-10 |
| Deduplication and lifecycle | ISS-01 to ISS-12, NTF-02, NTF-03 |
| Alerts and cooldowns | NTF-01 to NTF-09 |
| Scheduling and politeness | SCH-01 to SCH-08 |
| Domain ownership and verification lapse | SEC-12, SEC-13, REL-10, E2E-04 |
| Egress safety (SSRF) | SEC-01 to SEC-10, SEC-15 |
| Tenant isolation | TEN-01 to TEN-10, E2E-07 |
| Billing and entitlements | BIL-01 to BIL-10, E2E-05, E2E-06, SCH-06 |
| Reliability and idempotency | REL-01 to REL-11, SCH-02, SCH-08 |
| Accessibility | A11Y-01 to A11Y-04 |
| Performance and scale | PERF-01 to PERF-05 |

### Exploratory and manual checklist

Run before each release, by someone other than the author, with a fresh account.

- Sign up with a plus-address and a mobile-length email; confirm every transactional email renders in Gmail, Outlook web and Apple Mail, light and dark.
- Add a domain with typos, with `https://`, with a path, with uppercase, with a non-Shopify site; check messages are clear and nothing unsafe is fetched.
- Verify by DNS TXT and by meta tag; remove each proof and watch the lapse flow.
- Throttle the network in browser dev tools while onboarding; check progress and error states.
- Change the same product three times in a minute through a real theme editor on a test store; read the resulting alerts for sense and tone.
- Open the app in two browsers as two roles; try forbidden actions by editing URLs.
- Click every link in every email, including from a logged-out browser.
- Read each suggested-action text aloud; it must tell a merchant what to check first.
- Zoom to 200%, use only the keyboard, then a screen reader on the Issues page.
- Delete a site mid-scan; confirm no orphan jobs or emails follow.

### Beta test plan

The beta runs three weeks on real storefronts plus fakestore, to measure detection accuracy, false positives and time to detect before any outside customer is onboarded.

| Store | Why it is in the beta | Specific checks |
| --- | --- | --- |
| Seissense GCC (gcc.seissense.com) | Shopify Plus, multi-market and multi-currency storefront | Locale and market redirects must not raise RDR issues (RDR-07); currency or market changes must not change SEO hashes |
| Seissense UK (seissense.com) | Larger catalogue and heavier editing activity | Sitemap child handling, noindex on draft or reflective-line pages, volume of real changes |
| Love Boo (loveboo.com) | Different theme and app stack | Image CDN behaviour, theme app output in HTML, bot protection behaviour |
| Fixture stores (5 to 10) | Controlled faults at scale | Chaos mix from the standard scenarios, run continuously |

**Method**

1. Week 0: verify each real domain (meta tag in the theme), run baseline scans, review every issue by hand and classify it true or false.
2. Weeks 1 to 3: monitoring runs live. Keep a ground-truth log (spreadsheet) of every intentional change the team makes, with timestamp and what changed.
3. Seeded changes on each real store use one unlisted test product (published, not in any collection or sitemap-linked navigation) toggled through each fault: unpublish, handle change without redirect, image removed, SEO title edit, noindex via theme, redirect edit. No live customer-facing product is broken on purpose.
4. Fixture stores replay the full scenario catalogue daily, including `site-down` and `flap-5xx`.
5. Review alerts weekly; each false alert gets a ticket and, once fixed, a regression test with an ID in this section.

**Success metrics**

| Metric | Target |
| --- | --- |
| Detection recall on ground-truth and seeded changes | At least 95% |
| False positive rate (alerts reviewed as wrong, share of all alerts) | Under 2%, and no more than 1 false alert per store per week |
| Time to detect, watchlist items | Median 15 minutes or less, p95 30 minutes or less |
| Time from confirmation to email delivered | Under 2 minutes, p95 |
| Politeness | Zero 429s caused by Klyroo on real stores; request logs within concurrency and spacing limits |
| Storefront impact | No measurable change in store response times attributable to checks (compare before and after on the same pages) |
| Operational | Zero lost jobs, zero duplicate emails, no unhandled errors in Sentry for 7 consecutive days |

**Exit criteria:** all targets met for the final 7 days, no open Critical or High defects, and the review log shows every false positive converted to a regression test.

### Release acceptance criteria

Adapted from PRD section 20 for the storefront-only design; the private beta can start when every item passes in staging.

1. A merchant can register, add a Shopify domain and prove ownership by DNS or meta tag (E2E-01, E2E-04, SEC-12).
2. The first scan finds sitemap, product, collection and image resources and completes within 5 minutes for a 500-URL store (E2E-01, SCH-08).
3. Broken product and collection URLs are detected and confirmed, not reported on a single failure (URL-02 to URL-07).
4. Missing and failing product images are detected with the right subtype (IMG-01 to IMG-08).
5. A product that disappears from the sitemap or starts returning 404 is detected, including watchlist severity (PRS-01 to PRS-11).
6. Redirect changes, loops, long chains and dead destinations are detected without false alerts on locale redirects (RDR-01 to RDR-09).
7. SEO metadata changes are recorded with before and after values and can be marked expected (SEO-01 to SEO-10).
8. A site outage produces one site-level issue, not thousands (URL-08, URL-09).
9. Issues appear in the dashboard, can be acknowledged, resolved or ignored, and history is kept per plan (ISS-01 to ISS-12, UI-01 to UI-05).
10. Email alerts arrive within 2 minutes of confirmation, without duplicates or storms (NTF-01 to NTF-09).
11. Monitoring runs on schedule without anyone opening the app, respects politeness limits, and survives restarts, duplicate jobs and outages (SCH-01 to SCH-08, REL-01 to REL-11).
12. Subscription state and limits change only through verified Polar webhooks and are enforced server side (BIL-01 to BIL-10).
13. One organisation can never read or write another's data (TEN-01 to TEN-10, E2E-07).
14. The fetcher cannot be used to reach internal addresses or oversized or hostile content (SEC-01 to SEC-10, SEC-15).
15. Monitoring pauses safely when domain verification lapses and resumes on re-verification (REL-10).
16. Accessibility and performance gates pass (A11Y-01 to A11Y-04, PERF-01 to PERF-05).
17. The beta exit criteria above are met on at least three real storefronts and the fixture stores.
