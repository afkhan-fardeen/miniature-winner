## Security and threat model

Klyroo Watch fetches URLs that third parties influence and stores text from their pages, so the three dominant risks are SSRF from our servers, abuse of the fetcher against other people's sites, and cross-tenant data leakage. Each has a named control and a test prefix below.

### Threat model

| ID | Asset | Threat | STRIDE | Mitigation | Tests |
| --- | --- | --- | --- | --- | --- |
| T01 | Internal network, cloud metadata | SSRF via the site domain, sitemap-listed URLs, image URLs or redirect `Location` headers pointing at private or metadata addresses | E, I | Single SSRF-safe fetch function (below) is the only code allowed to make outbound requests; lint rule bans raw `fetch`/`undici` elsewhere | SEC-01..SEC-12 |
| T02 | Fetcher integrity | DNS rebinding: hostname resolves to a public IP at validation and a private IP at connect | T, E | Resolve once, validate every record, connect to the pinned IP with a custom `lookup`; never re-resolve | SEC-04 |
| T03 | Fetcher integrity | Alternate encodings: decimal, octal or hex IPv4, IPv4-mapped IPv6, NAT64, 6to4, Teredo, `169.254.169.254`, `fd00:ec2::254`, `localhost`, trailing-dot hosts | E | Parse with the WHATWG URL parser, reject any IP-literal host, then block-list the resolved addresses (list below) | SEC-02, SEC-03 |
| T04 | Fetcher integrity | Redirect hops into private space or off-site | E | Redirects followed manually; every hop re-runs the full algorithm; max 10 hops; loops detected | SEC-05, RDR-* |
| T05 | Third-party sites | Klyroo used as a request cannon: a sitemap lists thousands of URLs on another host, or a user adds a victim domain | D | Host binding to verified hosts only; per-host limiter (concurrency 2, 250 ms spacing) shared across all orgs; honour 429/Retry-After; global circuit breaker | SEC-06, SEC-07 |
| T06 | Domain verification | Bypass: guessable token, verifying someone else's host, stale proof kept forever | S, E | 256-bit random token bound to org and host; checks use the SSRF-safe fetcher; weekly re-verification; lapse path (below) | SEC-13..SEC-18 |
| T07 | Tenant data | Cross-tenant read or write through a missing RLS policy, a service-role key in the browser, or a trusted client-supplied org id | I, T | RLS enabled on every tenant table with deny-by-default; org id derived from membership on the server, never from the request; service-role key only in worker runtime | TEN-* |
| T08 | Accounts | Credential stuffing, session fixation, CSRF on state-changing routes | S, E | Supabase Auth; httpOnly, Secure, SameSite=Lax cookies; Origin check on route handlers; login rate limit; optional TOTP MFA for owners | AUTH-* |
| T09 | Billing state | Forged Polar webhook grants a paid plan | S, T | Standard Webhooks signature on the raw body, 5-minute timestamp window, idempotency on `webhook-id` | BIL-*, SEC-19 |
| T10 | Email state | Forged Resend webhook suppresses or un-suppresses recipients | S, T | Svix signature verification with the raw body (header names to verify); `svix-id` dedup | NTF-*, SEC-20 |
| T11 | Recipients | Header or content injection in alert emails (CR/LF in subject, injected links) | T | No user input in headers; subjects built from an allow-list of fields, truncated, CR/LF stripped; recipients only from verified org members; links built from a fixed base URL plus ids | NTF-*, SEC-21 |
| T12 | Dashboard users | Stored XSS from page titles, meta descriptions, canonical URLs or handles captured from hostile pages | T, E | Store extracted text only, never raw HTML; React escaping; no `dangerouslySetInnerHTML`; strip control and bidi override characters; length caps; CSP | SEC-22, UI-* |
| T13 | Resources | Memory or CPU exhaustion: huge bodies, gzip bombs, XML entity expansion, deep sitemap indexes | D | Streamed byte caps counted after decompression; parser with entities and DTD disabled; sitemap index depth 2; per-fetch and per-job time budgets | SEC-08..SEC-10 |
| T14 | Secrets | Leaked service-role key, Resend or Polar secrets, cron secret | I | Vercel encrypted env vars per environment; nothing secret in `NEXT_PUBLIC_*`; gitleaks in CI; rotation schedule; secrets never logged | SEC-23 |
| T15 | Build pipeline | Malicious or compromised dependency, beta Astryx releases | T | Committed lockfile, exact version pins for Astryx and StyleX, install scripts off by default, dependency audit and Renovate PRs, 2FA on GitHub, Vercel and npm | SEC-24 |
| T16 | Public scan | Anonymous scan used for reconnaissance or abuse | D, I | Turnstile CAPTCHA, 3 scans per IP per day, 50-URL cap, results kept 24 hours, same SSRF-safe fetcher | SEC-25 |
| T17 | Accountability | No record of who changed a site, plan or member | R | Append-only `audit_log` (below) | SEC-26 |
| T18 | Personal data | Retained data outlives need; deletion requests unmet | I | Retention schedule and deletion jobs (below) | SEC-27 |
| T19 | UI | Clickjacking, mixed content | T | `frame-ancestors 'none'`, HSTS, `upgrade-insecure-requests` | SEC-28 |

### SSRF-safe fetch algorithm

All outbound HTTP goes through `safeFetch(url, ctx)`, where `ctx` holds the site's verified host set, the hop count and the request budget. Steps run in this order and any failure returns a typed error with a reason code, never a partial response.

1. Parse with `new URL(input)`. Reject if parsing throws. Allow schemes `https:` and `http:` only; ports must be default (80, 443); reject userinfo (`user:pass@`).
2. Normalise the hostname to lowercase punycode with the trailing dot removed. Reject if it is an IPv4 or IPv6 literal in any form (the WHATWG parser has already turned decimal, octal and hex forms into dotted quads, so the check is on the parsed result).
3. Host binding: the hostname must be in `ctx.verifiedHosts` (the site's primary host plus up to 5 declared aliases such as the `www` or `myshopify.com` host). For image checks, the allow-list also includes the Shopify CDN hosts (`cdn.shopify.com`, others to verify). Any other host is recorded as `external_host_skipped` and not fetched.
4. Resolve A and AAAA records once, in our code, with a 2-second timeout. Reject if there are no records or more than 8.
5. Validate every returned address against the block list. If any address is blocked, reject the whole host. Do not choose the safe record.
6. Pin: connect to one validated IP using a custom `lookup` in an `undici` `Agent`. Send `Host` and TLS SNI as the original hostname. Certificate verification stays on.
7. Acquire the per-host limiter (concurrency 2, 250 ms spacing, token bucket in Postgres) before opening the socket. If the host is in circuit-breaker backoff, defer the job instead of failing it.
8. Send GET or HEAD with the fixed `KlyrooWatch/1.0` user agent, `Accept-Encoding: gzip, br`, no cookies and no credentials, with redirects set to manual.
9. Timeouts: 3 s connect, 5 s to first byte, 10 s total. Body caps counted after decompression: 2 MiB for HTML, 10 MiB for sitemaps. Abort the stream when exceeded and return `body_too_large`.
10. On 3xx, resolve `Location` against the current URL and restart from step 1 with hop + 1. Maximum 10 hops. Stop on a repeated URL (`redirect_loop`). A target host outside the verified set is recorded as the final destination but not fetched.
11. Parse only what is needed: stream HTML to the end of `<head>` (cap 512 KiB), parse sitemaps with a parser that has DTD and external entities disabled and rejects nesting deeper than 20. Never execute scripts or render.
12. Log the decision and reason code, never bodies or headers.

Block list, checked on every resolved address:

| Family | Ranges |
| --- | --- |
| IPv4 | 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.0.2.0/24, 192.168.0.0/16, 198.18.0.0/15, 198.51.100.0/24, 203.0.113.0/24, 224.0.0.0/4, 240.0.0.0/4 |
| IPv6 | ::/128, ::1/128, fc00::/7, fe80::/10, ff00::/8, 2001:db8::/32, 2001::/32 (Teredo), 2002::/16 (6to4) |
| Embedded IPv4 | `::ffff:0:0/96` and `64:ff9b::/96`: extract the inner IPv4 and re-check it against the IPv4 list |

Defence in depth: the worker has no route to our own infrastructure except the public Supabase pooler, and the Supabase host is not in any verified host set, so host binding blocks it too.

### Domain verification flow

States: `unverified` → `pending` → `verified` → `lapsing` → `lapsed`.

| Step | What happens |
| --- | --- |
| 1. Add site | User enters a hostname. Normalise, reject IPs, reject hosts on the abuse deny-list, reject hosts already `verified` for the same org. Site row is `pending`. |
| 2. Token | Server generates 32 bytes from `crypto.randomBytes`, base64url-encoded, stored with `org_id`, `host`, `created_at`. The token is not secret but is bound to one org and host, expires after 14 days, and is regenerated on request. |
| 3. Instructions | Two methods shown side by side. DNS: TXT record at `_klyroo.<host>` with value `klyroo-verify=<token>`. Meta tag: `<meta name="klyroo-site-verification" content="<token>">` in the theme `<head>`, which a Shopify merchant can add in `theme.liquid`. |
| 4. Check | "Verify now" button plus automatic retries at 1, 5, 15 minutes and hourly for 24 hours. DNS check uses two resolvers and passes if any returns the exact value. Meta check calls `safeFetch` on the homepage, follows only same-host redirects, and requires an exact `content` match. |
| 5. Verified | Row becomes `verified`, `verified_method` and `verified_at` are saved, and the first scan is enqueued. |
| 6. Re-verify | A weekly job re-runs the method that succeeded. A pass resets the strike counter. SERVFAIL, timeouts and fetch errors are inconclusive and add no strike. A definite miss (record absent, tag absent or different) adds one strike, rechecked every 24 hours. |
| 7. Lapsing | 3 strikes: state `lapsing`, owner and admins emailed, banner shown, monitoring continues for 7 days at the daily sweep only. |
| 8. Lapsed | After 7 days without a pass: monitoring stops, alerts stop (except billing and verification notices), data is kept for 30 days, then purged by the retention job. Re-verifying restores `verified` and resumes the schedule. |

More than one org may hold a valid proof for the same host (an agency and its client). Each org counts the site against its own limits, but the per-host limiter is global, so extra tenants never multiply load on the target store. Where several orgs monitor the same host, public fetch results may be shared through a short-lived cache keyed by URL.

### Authorisation rules

Roles are `owner`, `admin`, `member`, `viewer`. Role checks live in a `security definer` SQL function `has_org_role(org_id, min_role)` with a fixed `search_path`, used by every RLS policy, and are repeated in server actions. Plan limits are a separate check from role.

| Capability | Owner | Admin | Member | Viewer |
| --- | --- | --- | --- | --- |
| View sites, issues, history | Yes | Yes | Yes | Yes |
| Acknowledge, resolve, ignore issues | Yes | Yes | Yes | No |
| Edit watchlist and own notification preferences | Yes | Yes | Yes | Own prefs only |
| Add, remove or verify sites | Yes | Yes | No | No |
| Invite or remove members, change roles | Yes | Yes (not owners) | No | No |
| Billing portal, change plan | Yes | No | No | No |
| Delete organisation, transfer ownership | Yes | No | No | No |
| View audit log | Yes | Yes | No | No |

An org always keeps at least one owner. Role changes and removals take effect on the next request because policies read membership live.

### Rate limiting

| Surface | Limit | Mechanism |
| --- | --- | --- |
| Login, signup, password reset | 10 per IP per 15 min; 5 per account per 15 min | Postgres sliding-window counter via RPC, plus coarse Vercel WAF rules (plan availability to verify) |
| Verification checks | 12 manual checks per site per hour | Postgres counter |
| Public scan | 3 per IP per day, Turnstile required | Postgres counter plus CAPTCHA |
| Authenticated API and server actions | 120 per user per minute | Postgres counter |
| Webhook endpoints | Signature check first; unsigned requests rejected before any DB work | Handler order |

### Audit log

`audit_log(id, org_id, actor_user_id, actor_type, action, target_type, target_id, ip, user_agent, metadata jsonb, created_at)`, insert-only (no UPDATE or DELETE policy; revoked from app roles). Recorded actions: login and MFA changes, site added, verified, lapsed, removed, role changes, invitations, billing plan changes, issue ignore rules, data export and deletion requests. Metadata never holds secrets or full email bodies. Retention 400 days.

### Retention and deletion

| Data | Retention | Trigger |
| --- | --- | --- |
| Account email and name | Life of account plus 30 days | Account deletion request |
| Check results, issues, metadata snapshots | Plan history window (30, 90 or 365 days) after creation or resolution | Nightly purge job |
| Public one-off scan results | 24 hours | Hourly purge |
| Email outbox | 90 days | Nightly purge |
| Webhook events | 90 days (matches Polar's redelivery window) | Nightly purge |
| Audit log | 400 days | Nightly purge |
| Lapsed or restricted org data | 30 to 60 days after lapse (set in Open questions) | Retention job |

Organisation deletion is soft for 14 days (recoverable by the owner), then a hard cascade delete. User data requests are answered within 30 days with a JSON and CSV export; Polar customer records are deleted through the Polar API as part of the same job. Stored page data is public storefront content, so personal data is limited to member names, emails, IP addresses in the audit log and billing identifiers.

### HTTP security headers and CSP

Applied to every response, with `Cache-Control: no-store` on authenticated pages and API routes.

| Header | Value |
| --- | --- |
| Strict-Transport-Security | `max-age=63072000; includeSubDomains` (add `preload` after the apex is confirmed HTTPS-only) |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | `camera=(), microphone=(), geolocation=(), payment=()` |
| Cross-Origin-Opener-Policy | `same-origin` |
| X-Frame-Options | `DENY` (paired with `frame-ancestors 'none'`) |

The app (`app.watch.useklyroo.com`) is fully dynamic and authenticated, so it uses a per-request nonce CSP set in `proxy.ts`, as the [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy) describes. Nonces require dynamic rendering and are incompatible with Partial Prerendering, so PPR stays off for the app.

```
default-src 'self';
script-src 'self' 'nonce-{nonce}' 'strict-dynamic';
style-src 'self' 'nonce-{nonce}';
img-src 'self' data: blob:;
font-src 'self';
connect-src 'self' https://{project}.supabase.co wss://{project}.supabase.co https://*.ingest.sentry.io;
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none';
upgrade-insecure-requests;
```

Notes: development adds `'unsafe-eval'` only. The UI never embeds merchant images, so `img-src` has no third-party hosts. Astryx compiles StyleX to static CSS, so `style-src 'self'` should hold; confirm in the Phase 0 spike and, if Astryx emits inline style attributes, add `style-src-attr 'unsafe-inline'` rather than `'unsafe-inline'` on `style-src`. Ship the policy as `Content-Security-Policy-Report-Only` in preview for one week before enforcing. The marketing site (`watch.useklyroo.com`) is static, so it uses a header-only policy from `next.config.js` without nonces.

### Release security checklist

- [ ] RLS enabled on every table in `public`; the two-tenant test suite (TEN-*) is green in CI.
- [ ] Service-role key absent from the client bundle (CI greps the build output) and from every `NEXT_PUBLIC_*` variable.
- [ ] `safeFetch` is the only outbound HTTP path (lint rule passes); SEC-01..SEC-12 green against the hostile fixture server.
- [ ] Domain verification, lapse and re-verification paths tested end to end.
- [ ] Polar and Resend webhooks reject bad signatures, stale timestamps and replays.
- [ ] CSP enforced (not report-only) with zero violations in the last 7 days of preview traffic.
- [ ] Rate limits live on login, verification, public scan and API.
- [ ] Dependency audit has no high or critical findings; Astryx and StyleX pinned to exact versions.
- [ ] Secrets rotated since the last release if any contributor changed; gitleaks clean.
- [ ] Audit log writes verified for every action in the list above.
- [ ] Backups and point-in-time recovery enabled in Supabase; restore tested once.
- [ ] Deletion and export jobs run against a seeded test org.
- [ ] Privacy policy, bot page (`/bot`) describing the user agent and an abuse contact are published.
