# User flows

Every journey through Klyroo Sentinel with a step diagram and the edge cases that have a designed answer. Routes are on the app host unless stated. Vocabulary follows D4: Organisation, Site, Resource, Check, Issue, Alert. Screens, states and copy rules live in `docs/plan/07-ux.md`; the look is `docs/design/hoplite-spec.md`.

Conventions: `[Screen]` is a page, `(action)` is something the user does, `{state}` is a system state, `!` marks an error or edge case.

## 0. Navigation model

| Width          | Navigation                                                                                                                                                   | Notes                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1024 px and up | Sidebar: site switcher, organisation row, Overview, Issues (open count), Watchlist, Resources, Notifications, Settings; footer Help, Billing, account, theme | `Ctrl K` palette, `g` then a letter shortcuts, `/` focuses a filter, breadcrumbs on detail pages                                                                     |
| Under 1024 px  | Bottom tab bar: Overview, Issues, Watchlist, Resources, More                                                                                                 | Top bar: logo mark, site switcher (opens a sheet), search, notifications. More sheet: Notifications, Settings, Billing, Organisation, Account, Help, theme, sign out |

Rules for phones: 44 px minimum targets, safe-area insets on the top bar, tab bar, sheets and sticky bars, no hover-only affordances (hover styles sit behind `(hover: hover)`), tables become stacked cards under 640 px, filters open in a bottom sheet, forms carry `inputmode`, `autocomplete`, `enterkeyhint`, no horizontal scroll at 360 px, reduced motion removes sheet and skeleton animation. Route changes move focus to the page `h1`.

## 1. Sign-up to first overview

```
[Marketing / or /scan result] --(Monitor this store, ?domain=)--> [/signup?domain=]
   -> (create account) -> {verification email sent} -> [Check your email]
   -> (open link) -> /auth/callback -> {session}
   -> /onboarding (resume router)
        no sites            -> [Add your store]            step 1
        site unverified     -> [Verify ownership]          step 2
        verified, no scan   -> [Choose watchlist]          step 3
        scan running/done   -> [First scan] -> [Overview]  step 4
```

Step detail:

1. Add domain (`/sites/new`). Input normalises protocol, path, case, punycode. The domain from `/scan?domain=` or the sign-up form is prefilled. Shows "n of m sites used".
2. Verify ownership (`/sites/[id]/verify`). Tabs: DNS TXT and Meta tag. DNS has a provider selector (Shopify, Cloudflare, GoDaddy, Namecheap, Squarespace or Google Domains, other) with the exact clicks, and copy buttons for name, type and value. Meta has the tag and where it goes in `theme.liquid`.
3. Live verification panel: re-checks every 10 s, at most 5 times or 3 minutes. Then it stops and shows the specific reason, how long ago the last check ran, and three buttons: Check now, Switch to the other method, Copy instructions. A "What we looked for" disclosure shows host, record name or tag name, and the expected value with all but the first 6 token characters masked.
4. Choose watchlist (`/sites/[id]/watchlist/setup`). Suggested set (home, collections, first products), counter against the URL limit, Skip for now.
5. First scan (`/sites/[id]/scan`). Progress per stage with the check kinds it covers (URL, PRS, RDR, IMG, SEO), elapsed time, issues found so far, polled every 3 s. Done state: counts, "Go to Overview" and "What happens next" (monitoring cadence, alert preferences, watchlist, invite a teammate).

Edge cases:

| Case                                         | Behaviour                                                                                                               |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Email not verified, user tries the app       | Gate redirects to the check-your-email page; resend is rate limited                                                     |
| Link opened on another device                | Callback signs in there; the wizard resumes from server state                                                           |
| Browser closed mid-wizard                    | `/onboarding` routes to the first incomplete step; the verification token is kept (valid 14 days)                       |
| IP address, `localhost`, private name        | Rejected inline, nothing saved                                                                                          |
| Duplicate domain                             | "Already added" with a link to the existing site                                                                        |
| Plan site limit                              | Step 1 shows usage and "See plans" instead of the form; the switcher's Add site links to Billing                        |
| `*.myshopify.com`                            | Meta tag preselected, DNS explained as unavailable                                                                      |
| Verification reason `locked` (password page) | "Your storefront is password protected: use the DNS record method or remove the password"; Switch is the primary button |
| `redirect_external`                          | "Your domain redirects somewhere else: add the tag or record on the exact primary domain Shopify serves"                |
| `dns_unavailable`                            | "The DNS lookup timed out: try again in a minute"; no switch suggested                                                  |
| `status_403`, `status_429`, `blocked`        | "Your store blocked our check": try DNS, or allow the KlyrooSentinel user agent                                         |
| `txt_absent`, `meta_absent`                  | Propagation or placement advice; polling continues until the cap                                                        |
| Rate limit of 12 checks per site per hour    | Polling stops with "Too many checks. Try again in a few minutes."                                                       |
| Scan stage fails                             | Other stages continue, failed one is marked, banner says it will retry                                                  |
| Store throttles the crawler                  | "Scanning slowly to be polite to your store" with the longer ETA                                                        |
| User leaves during the scan                  | Page says so; an email follows when it is done                                                                          |

## 2. Returning user

```
[Login] -> (email + password or magic link) -> next param (validated, same origin) or /sites
[/sites] -> one site? -> [Overview]   many sites? -> [Sites list with status per site]
```

- Last viewed site comes from the URL; the switcher always shows the current domain with a status dot plus text for screen readers.
- A pending site shows "Waiting for verification" and links straight to its verify step.
- A lapsing or paused site shows a banner on Overview explaining why checks are not running.
- Session expiry mid-action: the action fails with "You were signed out", and the login page returns to the same URL.

## 3. Unverified public scan (`/scan?domain=`)

```
[Home form or /scan] -(domain)-> /scan?domain=shop.example.com
   -> {scan starts at once; progress with elapsed time, up to 40 s}
   -> results: summary counts, findings list, "checked 50 of 412 pages"
   -> (Monitor this store) -> app-host /signup?domain=shop.example.com -> section 1 (prefilled)
   -> /scan/[scanId] re-opens a stored result for 24 hours
```

| Outcome                 | Message and next step                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `invalid_domain`        | Explains what a store domain looks like                                                     |
| `denied`                | Only Shopify storefronts; government, education and platform domains are not scanned        |
| `rate_limited_ip`       | "You've used today's free scans" (3 per day) with the wait and a Create account button      |
| `rate_limited_domain`   | Scanned a moment ago; one fresh scan per 10 minutes, cached result served inside the window |
| `busy`                  | Scanner busy, try in a minute                                                               |
| `captcha_required`      | Reload and retry (Turnstile widget not wired in the UI yet)                                 |
| `not_shopify`           | No Shopify signals found; check the domain                                                  |
| `blocked`               | robots.txt or bot protection keeps us out; Create account to verify and monitor             |
| `unreachable`           | Did not answer; check spelling and password protection                                      |
| `failed`, `unavailable` | Try again, or create an account                                                             |
| `partial` result        | Banner says some pages timed out and were skipped                                           |
| Result expired          | `/scan/[id]` says results are kept 24 hours and offers a new scan                           |

The domain is carried in the sign-up link, so it is never typed twice (WCAG 3.3.7).

## 4. Invite a member and accept

```
[Settings > Organisation] -(email, role)-> {invite created, email queued}
   -> pending list: Resend (rate limited) / Revoke
Invitee: email link -> /invite?token=...
   signed out -> /login?next=/invite?token=... (or sign up with the same address)
   signed in  -> [Join organisation: name, role, what the role can do, expiry] -(Accept)-> /sites
```

Roles: viewer (read), member (triage, watchlists, preferences), admin (also sites, members, billing). Owners cannot be invited.

Edge cases: already a member; too many pending invites; resend too soon; expired, revoked or wrong-address token shows "This invitation can't be used" with the reason list; viewers and members see "Ask an owner or admin to invite people" instead of the form.

## 5. Issue lifecycle

```
{check fails twice, confirmed} -> New -> (opened) Open
   Open -> Acknowledge -> Acknowledged   (still re-detected, alerts calmed)
   Open/Acknowledged -> Resolve -> Resolved
        {still failing on next check} -> Reopened (labelled)
   Open -> Ignore (24 h / 7 d / 30 d / forever, this resource or this kind) -> Ignored (rule in Rules)
   RDR/SEO -> Mark expected -> value saved; same state raises no issue later
   {problem gone} -> Resolved automatically -> recovery email with duration
```

Where: row icons, bulk bar (select rows, then Acknowledge, Resolve, Ignore), issue detail action bar. On phones the detail action bar is one scrolling row pinned above the tab bar, and the bulk bar is pinned above the tab bar too.

Triage rules: acknowledge is optimistic with an 8 s Undo toast; bulk results read "27 updated, 3 failed"; viewers see no actions; Re-check now is limited to one per minute per resource; Pin to watchlist respects the URL limit and makes future failures Critical; evidence past retention shows "Evidence expired".

Filters (kind, severity, status, path) live in the URL; on phones severity chips scroll horizontally and the rest sit in a Filters sheet with an active count.

## 6. Watchlist

```
[Watchlist] empty -> (Set up watchlist) -> [Setup: search, checkboxes, counter, Select first 20]
   -> (Save) -> back to list;   (Unpin) on a row;   Pin from issue detail or resource page
```

Edge cases: over the plan URL limit disables extra checkboxes and says why; sitemap empty offers a pasted path; unpinning a URL with an open Critical keeps the issue but downgrades future ones.

## 7. Alerts preferences

`[Notifications]` has Inbox and Preferences tabs. Preferences: Critical, Warning, Info, daily and weekly summaries, recipients, send test email. A failed save reverts the switch and shows an inline error; a failed test says why (invalid address, rate limit). Cooldown text is read only.

## 8. Upgrade and billing (Polar)

```
[Billing] -> plan cards -> (Choose plan) -> Polar Checkout (hosted) -> back to /settings/billing
   {confirming payment} up to 60 s -> {active}   or "Taking longer than usual" + Refresh
[Billing] -> (Open billing portal) -> Polar portal (payment method, invoices, cancel)
```

Entitlements change only from the verified webhook, never from the checkout redirect. States: trial (days left), active, grace (card failed), restricted (over limit, new URLs frozen). Link failures offer retry and the support address. At a site or URL limit the blocked action links here with the limit and the next plan.

## 9. Pause and delete a site

`[Site settings > General]`: Pause stops checks and alerts, keeps history; Resume restarts. Delete needs the domain typed, explains data deletion and slot release, then returns to `/sites`. Paused sites show a banner and a "No data yet" Overview.

## 10. Empty, failed and blocked states

| Screen        | Empty                                                                                       | Failed                                           | Blocked or limited               |
| ------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------- |
| Overview      | "Your first scan is running" with link                                                      | Retry card; failed monitor shows Needs attention | Paused or lapsing banner         |
| Issues        | "No open issues. Last checked 4 minutes ago." or "No issues match these filters" with Clear | Banner, last good data kept                      | Viewers see no row actions       |
| Issue detail  | n/a                                                                                         | "This page was removed or you don't have access" | Evidence expired notice          |
| Watchlist     | Setup prompt                                                                                | Retry banner                                     | URL limit message                |
| Resources     | "Resources appear after your first scan" or no match                                        | Banner                                           | n/a                              |
| Notifications | "You're all caught up"                                                                      | Toggle reverts with inline error                 | Test email rate limit            |
| Billing       | Trial days left                                                                             | Portal retry                                     | Restricted banner                |
| Scan (public) | n/a                                                                                         | See section 3                                    | Rate limits, robots, not Shopify |

## 11. Test coverage

`tests/e2e/app-flows.spec.ts` runs at 1280 px and 360 by 740: verification failure and recovery, onboarding stepper to the what-happens-next state, public scan success, limits and sign-up link, invite and revoke, triage. The 360 px suite also covers the bottom bar (targets, active state, safe pinning), More and site sheets, the filter sheet, no horizontal scroll on every app route, axe in light and dark for the shell and sheets, and reduced motion. `tests/e2e/a11y.spec.ts` covers axe on every screen, light and dark. Reason copy is unit tested in `tests/unit/app/verify-reasons.test.ts`.
