## Notifications and billing: implementation notes

Changes needed outside A4 paths, plus deviations from 08-notifications-billing.md forced by the committed schema.

### Needed from the data layer (not modified by A4)

| Need                                                                                                       | Why                                                              | Proposal                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.email_suppressions(email text pk, reason text, source text, created_at timestamptz default now())` | Bounce/complaint suppression (`PgSuppressionStore`) has no table | Create it; `grant select, insert, update, delete` to `engine`; RLS policy for engine; owners read via a view later                                                                                                           |
| `alert_status` has no `delivered`, `bounced`, `complained`, `cancelled`                                    | Plan state machine has them                                      | A4 maps: bounce/complaint/suppressed/stale-cancel -> `suppressed` with `payload.suppressed_reason`; delivered is ledger-only                                                                                                 |
| `alerts_outbox` has no `locked_until`                                                                      | Lease for `sending` rows                                         | A4 uses `next_attempt_at = now + 2 min` as the lease; sweeper returns expired `sending` rows to `pending`                                                                                                                    |
| `alerts_outbox` has no recipient column                                                                    | Email is per member                                              | Recipients resolved at drain time from `org_members` + `notification_prefs`; emails via injected `lookupEmails` (Supabase admin API; engine cannot read `auth.users`). Optional `payload.to` for system mail                 |
| Org timezone, digest hour, always-send flag                                                                | No columns, no `digest_runs`                                     | Read from `sites.settings` jsonb (`timezone`, `digest_hour`, `always_send_digests`); duplicate digests prevented by dedupe key `digest:<kind>:<site>:<local date>`                                                           |
| `subscriptions.provider_modified_at`, `grace_until`                                                        | Out-of-order protection and grace expiry                         | Out-of-order uses `webhook_events.payload.data.modified_at` of processed events. Grace expiry is NOT automated: a job must move `grace` -> `restricted` 7 days after the `past_due` event (needs a column or a ledger query) |
| `billing` role cannot insert into `alerts_outbox` or read `sites`                                          | Owner mail after webhook, excess-site list                       | Polar route sends notices through the engine pool (`enqueueAlert`). Alternative: grant insert on alerts_outbox to billing                                                                                                    |
| Quarantine table (BIL-09)                                                                                  | Unknown customer                                                 | Ledger row `status='ignored', error='unknown_customer'` plus operator alert hook; payload retained for 90 days                                                                                                               |
| Nightly Polar reconciliation job                                                                           | Plan requires it                                                 | DONE in `src/lib/billing/reconcile.ts`, daily from the tick, fail closed                                                                                                                                                     |

### Integration contract for the tick route and engine

- Call `drainOutbox({ db: enginePool, mailer: new ResendMailer({ apiKey }), suppressions: new PgSuppressionStore(db), lookupEmails })` once per tick, and `enqueueDueDigests(db)` before it. Both return counts.
- Email payload: `{ template, vars, event?: 'opened'|'reappeared'|'reminder', to?: string[], rendered? }`. Set `next_attempt_at` about 10 minutes ahead for warnings so coalescing has something to coalesce.
- Call `enforceSiteLimits(db, now)` from the tick to pause sites over the plan cap 7 days after a downgrade.
- Deep links use `/issues/<uuid>`, `/sites/<uuid>`, `/settings/billing`, `/settings/notifications`, `/invite`; the UI agent must serve these paths or tell A4 the real ones.

### Deviations and open points

- Resend Batch API is not used: one idempotency key per batch makes partial retries ambiguous. Sends are per recipient, throttled to 5 per second, key = outbox id (suffixed `:<email>` with several recipients).
- Bad Polar signature returns 401 (BIL-02); Polar docs suggest 403. Either is a failed delivery for Polar.
- Verified in Polar docs: Standard Webhooks headers, 5-minute tolerance, key schemes before and after 2026-09-08 (both accepted). Resend: Svix headers `svix-id/-timestamp/-signature` and the 24 h idempotency retention are from memory (verify). `bounce.type === 'Permanent'` for hard bounce (verify). Polar checkout field names `products`, `customer_ip_address` (verify).
- `customer.state_changed` and `order.refunded` are stored only; refunds still need manual review.
- Notices are sent after the webhook transaction commits; a failure there is not retried (event already processed).
- Templates are plain TS string renderers, not react-email (no dependency added).

### Invitations (A15)

`payload.only_to = true` sends only to `payload.to` (never owners or admins). The `invite` template links to `/invite?token=...`; the UI must serve that page (`members.preview`, `members.accept`).
