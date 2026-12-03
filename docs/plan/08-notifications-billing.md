## Notifications and billing

Alerts leave Klyroo through a transactional outbox that sends via Resend, and plan access changes only when a verified Polar webhook says so. Both paths are idempotent, retried and observable.

### Resend setup

| Item | Decision |
| --- | --- |
| Sending domain | `mail.useklyroo.com`, a subdomain shared by Klyroo products so Watch mail never shares reputation with company mail (confirm shared vs per-product) |
| From addresses | `Klyroo Watch <alerts@mail.useklyroo.com>`, `Klyroo Watch <digest@mail.useklyroo.com>`, `Klyroo <no-reply@mail.useklyroo.com>` for account mail; Reply-To `support@useklyroo.com` |
| DNS | Add the SPF and DKIM records the Resend dashboard shows for the domain (copy exact values from the dashboard); publish `_dmarc.mail.useklyroo.com` TXT `v=DMARC1; p=none; rua=mailto:dmarc@useklyroo.com`, move to `p=quarantine` after 30 clean days |
| Auth mail | Supabase Auth sends confirmation, magic link and password reset through Resend SMTP so one domain covers everything (verify SMTP settings) |
| API limit | [Default 10 requests per second per team](https://resend.com/docs/api-reference/rate-limit), shared across API keys; 429 responses include `retry-after`. Target 5 requests per second in the sender |
| Batching | Batch API takes up to 100 emails per call and counts as one request. Each To, CC or BCC recipient counts as one email toward the quota |
| Plan | Free tier is [100 emails per UTC day, 3,000 per month, 3 domains](https://resend.com/docs/knowledge-base/account-quotas-and-limits): enough for private beta only. Move to Pro before launch to remove the daily cap |
| Idempotency | Send with an `Idempotency-Key` equal to the outbox row id so a retried request cannot double-send (verify header support and retention window) |

Webhook endpoint `/api/webhooks/resend`, signed by Svix; verify the signature on the raw body with the Resend or Svix SDK (confirm header names in the [verification guide](https://resend.com/docs/webhooks/verify-webhooks-requests)). Retries reuse the same `svix-id`, so it is the dedup key. Events handled:

| Event | Action |
| --- | --- |
| `email.delivered` | Outbox status `delivered` |
| `email.delivery_delayed` | Status stays `sent`; counter incremented; flag the row after 3 delays for the same address |
| `email.bounced` | Status `bounced`; insert address into `email_suppressions` (hard bounce); stop sending to it |
| `email.complained` | Status `complained`; suppress the address for all non-security mail; notify owner in-app |
| `email.suppressed` | Status `suppressed`; mirror into `email_suppressions` |
| `email.failed` | Status `failed`; counted in the internal failure alert (below) |
| Others (`opened`, `clicked`, domain, contact events) | Ignored; open and click tracking stay off |

Suppression handling: `email_suppressions(email, reason, source, created_at)` is global. The sender checks it before every send and cancels with status `suppressed`. Org owners see a banner "Alerts to name@example.com are paused: the address bounced", with a button to send a test message once they fix the mailbox, which clears a soft suppression after a successful delivery. Digests include `List-Unsubscribe` and `List-Unsubscribe-Post` headers for one-click unsubscribe.

### Alert types

| Code | Event | Channels | Dedup and cooldown |
| --- | --- | --- | --- |
| A01 | Critical issue opened | Email, in-app | One per issue open; reminders after 24 h and 72 h if still unacknowledged, then stop |
| A02 | Warning issue opened | Email (coalesced), in-app | Warnings for one site within a 10-minute window go in one email |
| A03 | Issue resolved by recheck | In-app; email only if A01 was sent and the user opted in | One per resolution |
| A04 | Issue reappeared after resolution | Email, in-app | New alert, flagged "reappeared"; 1 h cooldown per issue |
| A05 | Scans failing: site unreachable or blocked | Email, in-app | After 3 consecutive failed scans or 60 minutes; once per incident, one all-clear on recovery |
| A06 | Verification lapsing or lapsed | Email (owners and admins), in-app | Day 0, then day 3 and day 6 of the 7-day window |
| A07 | Daily summary | Email | One per site-day (see digest logic) |
| A08 | Weekly summary | Email | One per org-week |
| A09 | Plan limit reached (URLs or sites) | Email (owner), in-app | Once per limit per 7 days |
| A10 | Payment failed | Email (owner), in-app | Day 0, 3, 6 of grace |
| A11 | Subscription ending or access restricted | Email (owner), in-app | Once per state change |
| A12 | Onboarding: first scan complete, invitation | Email | Once |
| A13 | Flapping issue notice | In-app, email if critical | Once per 6 h per issue |

### Templates

| Template | Subject pattern | Variables (all escaped) |
| --- | --- | --- |
| `critical_issue` | `[Critical] {issue_title} on {site_host}` | site host, issue title (truncated to 60), URL path, first detected, status code, deep link |
| `warning_digest_burst` | `{n} issues detected on {site_host}` | counts by severity, top 5 issues, deep link |
| `issue_reappeared` | `Reappeared: {issue_title} on {site_host}` | as `critical_issue` plus previous resolution time |
| `scan_failing` | `We can't reach {site_host}` | last error class, consecutive failures, what to check |
| `verification_lapsing` | `Verify {site_host} to keep monitoring` | days left, method, token instructions |
| `daily_summary`, `weekly_summary` | `{site_host}: daily report, {date}` | counts, health score delta, top open issues |
| `limit_reached` | `You've reached your {limit} limit` | usage, plan, upgrade link |
| `payment_failed`, `access_restricted` | `Payment failed for Klyroo Watch` | grace end date, portal link |
| `invite`, `welcome` | `You're invited to {org_name}` | inviter name, expiry |

Rules: subjects and bodies take values only from this table's variables; hostnames and page text are HTML-escaped; CR and LF are stripped from anything used in a header. Links are built from `https://app.watch.useklyroo.com` plus ids, never from captured URLs. Templates are React components rendered to HTML and plain text, snapshot-tested.

### Deduplication and cooldown rules

1. Every notification has `dedup_key = {org_id}:{site_id}:{code}:{subject_id}:{epoch}`, where `epoch` increments on each state change (opened, reappeared, reminder 1, reminder 2). A unique index on `dedup_key` makes enqueueing idempotent.
2. An issue triggers at most one email per 24 hours unless its severity increases.
3. Burst coalescing: more than 5 alert-worthy issues for one site within 10 minutes become one burst email; the issues still appear individually in-app.
4. Flapping: an issue that opens and resolves more than 3 times in 6 hours produces one A13 notice and a 6-hour cooldown; the issue keeps its history.
5. Volume caps: 20 emails per site per day and 100 per org per day, after which alerts roll into the next digest with an in-app banner. Critical alerts are exempt up to 50 per org per day.
6. Recipients are org members whose preference for that severity and site is on. Owners always receive A05 to A11.
7. Quiet hours are not in v1.

### Outbox pattern

The outbox row is inserted in the same database transaction that changes the issue, so an alert can never be lost or sent for a rolled-back change.

```sql
create table email_outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, site_id uuid, issue_id uuid,
  template text not null, to_email text not null, payload jsonb not null,
  dedup_key text not null unique,
  status text not null default 'pending',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  provider_message_id text, last_error text,
  created_at timestamptz not null default now(), sent_at timestamptz
);
create index on email_outbox (status, next_attempt_at);
```

Sender job (runs on the one-minute scheduler tick defined in the architecture section; endpoint secured with the cron secret):

1. Claim up to 50 rows with `status = 'pending' and next_attempt_at <= now()` using `FOR UPDATE SKIP LOCKED`; set `status = 'sending'` and `locked_until = now() + 2 minutes`.
2. Skip rows to suppressed addresses (status `suppressed`) and rows whose issue was resolved while the row waited more than 30 minutes (status `cancelled`; in-app notice only).
3. Send through the Batch API (up to 100 per call, at most 5 calls per second) with the outbox id as the idempotency key.
4. On success store `provider_message_id`, set `sent`. On 429 or 5xx, back off at 30 s, 2 min, 10 min, 1 h and 6 h, maximum 6 attempts, then `failed` and an internal operator alert. On 4xx validation errors set `failed` with no retry.
5. A sweeper returns rows stuck in `sending` past `locked_until` to `pending`.
6. Render the email when enqueuing and store it in `payload`, so a later template change cannot alter an alert already queued.

Status transitions:

| From | To | Cause |
| --- | --- | --- |
| pending | sending | Claimed by sender |
| sending | sent | Resend accepted the request |
| sending | pending | Retryable error, or lease expired |
| sending | failed | Non-retryable error or attempts exhausted |
| pending | suppressed | Address in `email_suppressions` |
| pending | cancelled | Issue resolved while queued more than 30 minutes |
| sent | delivered | `email.delivered` |
| sent | bounced | `email.bounced` |
| sent, delivered | complained | `email.complained` |

Operator alert: if more than 5% of sends in an hour end `failed` or `bounced`, or the oldest `pending` row is older than 10 minutes, page the operator through Sentry and an email to the founder's separate mailbox.

### Digest logic

- Daily summary: sent at 08:00 in the org's IANA timezone (default taken from the browser at signup, e.g. `Asia/Bahrain`), covering the previous 24 hours: new issues, resolved issues, open critical issues, checks run, health score change.
- Weekly summary: Monday 08:00 org time, covering 7 days with trend counts.
- A digest is skipped when nothing changed and no issues are open, unless the user turned on "always send".
- A `digest_runs(org_id, site_id, kind, period_end)` row with a unique constraint prevents duplicates. The scheduler selects orgs whose local time has passed the target and that have no run for the period.
- Local-time maths uses an IANA timezone library, so daylight-saving changes cannot skip or double a digest.
- Content is built from the database when the digest is enqueued, then stored in the outbox like any other email.

### Preferences

| Scope | Setting | Default |
| --- | --- | --- |
| Per user per site | Critical alerts | On |
| Per user per site | Warning alerts | On |
| Per user per site | Informational alerts | Off |
| Per user per site | Daily summary | On |
| Per user per site | Weekly summary | Off |
| Per org | Timezone, digest hour | Browser timezone, 08:00 |
| Per org | "Always send digests" | Off |

Table `notification_preferences(org_id, site_id, user_id, severity flags, daily, weekly)`. Turning off critical alerts shows a confirmation explaining the risk. Viewers can change only their own preferences.

### In-app notifications

`notifications(id, org_id, site_id, kind, issue_id, severity, title, body, created_at)` with `notification_reads(notification_id, user_id, read_at)`, both under RLS by org membership. The bell shows unread count and the latest 20, with mark-read and mark-all-read. Live updates use Supabase Realtime on `notifications` (confirm RLS is applied to the Realtime channel), with a 60-second polling fallback. Retention 90 days.

### Polar billing

Plans (from the brief; prices proposed, not committed):

| Plan | Monthly | Sites | Monitored URLs | History | Notes |
| --- | --- | --- | --- | --- | --- |
| Starter | $19 | 1 | 500 | 30 days | Annual product at a discount, price to decide |
| Growth | $39 | 3 | 5,000 | 90 days | |
| Scale | $79 | 10 | 25,000 | 365 days | Priority support flag |

A `plans` table maps each Klyroo plan and interval to a `polar_product_id` and holds the entitlement values. Polar is the Merchant of Record; Klyroo never touches card data.

#### Checkout flow

1. An org owner clicks Upgrade; a server action checks the role and creates a Polar checkout session through the API.
2. The session uses the product id for the chosen plan and `external_customer_id = organisations.id`. Polar [creates the customer with that external id after a successful checkout](https://polar.sh/docs/features/checkout/session) and pre-fills the email. The server forwards the customer's IP so Polar can detect country and currency. Pass `org_id` and `plan_id` as metadata and set the success URL to `/settings/billing?checkout=success` (confirm both field names in the API reference).
3. The browser is redirected to the checkout URL on Polar.
4. On return, the billing page shows "Payment received, activating" and polls `/api/billing/status` every 2 seconds for up to 60 seconds. If entitlements have not changed it shows "Still processing, we'll email you" and stops polling.
5. Entitlements change only inside the webhook handler.

**Rule: a checkout success redirect, a query string, a client-side call or any browser-originated request never creates, upgrades or extends a subscription or entitlement. Only a verified Polar webhook, or the nightly reconciliation job reading the Polar API, can.**

#### Customer portal

An owner's "Manage billing" button creates a [customer session](https://polar.sh/docs/api-reference/customer-sessions/create-customer-session) (`POST /v1/customer-sessions/` with `customer_id` and a `return_url`) and redirects to the returned `customer_portal_url`. The portal handles payment method, invoices and cancellation; confirm whether plan switching is offered there or must be built as a checkout-with-update flow.

#### Webhook endpoint

`/api/webhooks/polar`, final canonical URL with no redirects (Polar [counts a redirect as a failed delivery](https://polar.sh/docs/integrate/webhooks/delivery)).

- Signature: Standard Webhooks. Headers `webhook-id`, `webhook-timestamp`, `webhook-signature`. The signature is `v1,` plus base64 HMAC-SHA256 over `{webhook-id}.{webhook-timestamp}.{raw body}`. Use the Polar SDK or a Standard Webhooks library with the `whsec_` secret (generated after 8 September 2026, so used as-is), on the raw body, rejecting timestamps more than 5 minutes off.
- Respond 2xx within 10 seconds. Polar retries failed deliveries with exponential backoff up to 10 attempts and disables the endpoint after 10 consecutive failed events, so the handler does only: verify, insert into `webhook_events`, process, return.
- Monitor endpoint health: alert the operator if no Polar event has been processed for 24 hours while active subscriptions exist, or on any `failed` webhook row.

Idempotent processing:

```sql
create table webhook_events (
  provider text not null, event_id text not null,        -- webhook-id header
  type text not null, payload jsonb not null,
  status text not null default 'received',               -- received | processed | failed | skipped
  attempts int not null default 0, error text,
  received_at timestamptz not null default now(), processed_at timestamptz,
  primary key (provider, event_id)
);
```

Handler: insert with `ON CONFLICT DO NOTHING`. If the row exists and is `processed`, return 200 and do nothing. Otherwise process in one transaction that updates `subscriptions` and `org_entitlements` and marks the event `processed`. Polar [does not guarantee delivery order](https://polar.sh/docs/integrate/webhooks/events), so each update applies only if the payload's `modified_at` is newer than the stored `provider_modified_at`, and ambiguous cases re-fetch the subscription from the API.

Events handled (names verified against the Polar events page):

| Event | Action |
| --- | --- |
| `subscription.created` | Create or update the subscription row; may not be active yet, so no entitlement change |
| `subscription.active` | Grant plan entitlements, clear grace, set `current_period_end` |
| `subscription.updated` | Catch-all: reconcile product, status, cancel flag and period end from the payload |
| `subscription.cycled` | Roll period dates; payment outcome comes from order and status events |
| `subscription.canceled` | Set `cancel_at_period_end`; access continues until period end |
| `subscription.uncanceled` | Clear `cancel_at_period_end` |
| `subscription.past_due` | Start grace (below) |
| `subscription.revoked` | End access: state `restricted` |
| `order.paid` | Record payment; if in grace, clear it |
| `order.refunded` | Record; a full refund of the latest order flags the org for manual review |
| `customer.state_changed` | Reconcile entitlements from active subscriptions (cross-check) |
| `customer.deleted` | Unlink `polar_customer_id`; raise operator alert |
| `checkout.updated`, `checkout.expired`, `checkout.created` | Store for audit only; never changes entitlements |
| `benefit.*`, `order.created`, `order.updated`, other | Store and mark `skipped` |

Reconciliation: a nightly job lists each org's Polar subscriptions through the API and corrects any drift from the stored state, so a missed or reordered event heals within 24 hours.

#### Entitlement model

`subscriptions(org_id, polar_subscription_id, polar_product_id, status, cancel_at_period_end, current_period_end, grace_until, provider_modified_at)` feeds a single function `compute_entitlements(org_id)` whose result is cached in `org_entitlements(org_id, plan_id, state, max_sites, max_urls, history_days, min_interval_minutes)`. Everything reads `org_entitlements`; nothing reads the subscription table directly.

States and transitions:

| From | Event or condition | To |
| --- | --- | --- |
| none | Trial started (if trials enabled) | trialing |
| none, trialing | `subscription.active` | active |
| trialing | Trial ends without payment (`subscription.revoked`) | restricted |
| active | `subscription.canceled` | active, flagged ending |
| active (ending) | `subscription.uncanceled` | active |
| active (ending) | Period end reached, `subscription.revoked` | restricted |
| active | `subscription.past_due` | grace (7 days) |
| grace | `subscription.active` or `order.paid` | active |
| grace | `subscription.revoked` or `grace_until` passed | restricted |
| restricted | `subscription.active` | active |
| restricted | 60 days with no active subscription | data purge per retention |

#### Enforcement points

| Limit | Where enforced | Behaviour at limit |
| --- | --- | --- |
| Sites | Add-site server action, plus a database trigger as backstop | Blocked with an upgrade prompt; verification still allowed if under limit |
| Monitored URLs | Resource discovery job | Watchlist URLs first, then sitemap order, up to the cap; the rest are `unmonitored_over_limit`, shown with a banner; nothing is deleted |
| History | Nightly purge job; read queries clamp to the window | Older rows purged |
| Check interval | Scheduler reads `min_interval_minutes` (15 on every plan in v1; the field exists for later gating) | Jobs scheduled no faster than allowed |
| Restricted state | Scheduler skips the org's sites; UI read-only | Data visible for 60 days |

All limits are enforced on the server and in the database; the UI only mirrors them.

#### Dunning, downgrade and trials

- Grace: on `subscription.past_due`, monitoring continues for 7 days. Owner emails go out on day 0, 3 and 6. Recovery returns the org to active; `subscription.revoked` or grace expiry moves it to restricted, reversible on payment. Polar's own payment-retry schedule decides when `revoked` arrives (confirm).
- Downgrade or cancel to a lower plan: nothing is deleted at once. Sites over the new limit are listed; the owner chooses which stay, and until they choose, the most recently added sites are paused after 7 days' notice. URLs over the cap drop to `unmonitored_over_limit` by priority. History beyond the new window is purged only after a 30-day warning period.
- Trial: proposed 14 days of Starter limits through a Polar product trial setting (confirm trial behaviour and whether a card is required). No separate free plan in v1; the free public scan is the acquisition path.
- Refunds and chargebacks: `order.refunded` on the latest order triggers manual review before any access change.

#### Test hooks

Use Polar's sandbox environment (confirm URL and keys) for end-to-end runs; keep recorded signed payloads as fixtures for every event above, including out-of-order and duplicate delivery. Resend is stubbed in tests with a fake transport that can return 429, 5xx and bounce events on demand.
