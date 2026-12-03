# Klyroo Watch v1 — shared brief for all plan authors

Product: storefront-only Shopify store monitoring SaaS (watch.useklyroo.com marketing, app.watch.useklyroo.com app). Owner: Fardeen, solo developer, GCC/UK based. Original PRD is in the conversation; this brief OVERRIDES the PRD where they differ.

## Locked decisions (do not reopen; flag conflicts in your summary instead)
- D1 No Shopify app, OAuth, Admin API, access tokens or webhooks in v1. All data comes from the public storefront: sitemap.xml (+ child sitemaps), /products.json and /collections.json when exposed, product/collection/page HTML, image URLs. An optional "connect Shopify" tier is v2 and out of scope, but nothing in v1 should block it.
- D2 Stack: Next.js (App Router, TypeScript strict) on Vercel; Supabase (Postgres, Auth, RLS; pgmq/pg_cron only if verified); Resend (email); Polar (billing, Merchant of Record, entitlements ONLY from verified webhooks); Astryx (Meta's open-source React 19 + StyleX design system, beta v0.1.6 as of July 2026) for UI; Sentry for errors; Vitest + Playwright for tests; GitHub Actions for CI. Modular monolith, no microservices.
- D3 Domain ownership proof (DNS TXT `klyroo-verify=<token>` or `<meta name="klyroo-site-verification" content="<token>">` on the homepage) is required before any recurring monitoring. Unverified domains get only a rate-limited, capped one-off public scan (no storage of results beyond 24h).
- D4 Vocabulary: Organisation (tenant) → Site (a monitored storefront domain) → Resource (a product/collection/page URL) → Check (kind below) → Check result → Issue (deduplicated, lifecycle New/Open/Acknowledged/Resolved/Ignored) → Alert (a notification).
- D5 Check kinds and codes: URL (broken URL, status, redirect loops), IMG (missing/broken image), PRS (presence: resource disappears from sitemap or starts 404ing; merchant "must stay live" watchlist), RDR (redirect destination changes/chains/loops), SEO (title, meta description, canonical, robots changes with before/after snapshot).
- D6 Severity: Critical / Warning / Info. Critical examples: watchlist product 404/5xx/disappears. Warning: unexpected redirect destination, SEO title change, secondary image missing. Info: metadata updated.
- D7 Plans (proposed): Starter $19, 1 site, 500 monitored URLs, 30-day history; Growth $39, 3 sites, 5,000 URLs, 90 days; Scale $79, 10 sites, 25,000 URLs, 365 days. Unit is monitored URLs, not products.
- D8 Schedule defaults: watchlist and top URLs every 15 min; sitemap diff every 15–60 min; full URL sweep daily; images every 6 h; redirects every 6 h; SEO daily. Politeness: per-site concurrency <= 2, >= 250 ms spacing, honour 429/Retry-After, UA `KlyrooWatch/1.0 (+https://watch.useklyroo.com/bot)`. Failures are retried and confirmed from a second attempt after a delay before an issue is created.
- D9 Hosts: app.watch.useklyroo.com (app), watch.useklyroo.com (marketing site).
- D10 Test case ID convention: `<AREA>-<NN>` with areas URL, IMG, PRS, RDR, SEO, ISS (issue lifecycle), SCH (scheduler/queue), NTF (notifications), BIL (billing), AUTH, TEN (tenancy/RLS), SEC, REL, UI, A11Y, PERF, E2E.
- D11 Targets (initial, not guarantees): first scan within 5 min of verification; alert within 2 min of a confirmed issue; false positive rate < 2%; monitoring availability 99.9%.

## Output rules
- Write ONLY to the file(s) assigned to you under /home/claude/plan/. Do not call any Claude Docs tools and do not touch the doc.
- Each file is markdown that starts with `## <Section heading>` (H2), uses `###` for subsections, pipe tables for item × attribute data, bullets only for parallel items, code blocks for SQL/config.
- First sentence of each section states its point. Sentences under 25 words. No emoji, no filler, no recap, no "this document". Specifics: numbers, names, limits.
- Verify any external-platform claim (Vercel cron and function limits, Supabase queues/pgmq/pg_cron, Polar webhooks, Resend limits, Astryx with Next.js and StyleX setup) with WebSearch/WebFetch. Label anything you could not verify as "(verify)". Link sources inline as [name](url).
- Be concrete enough that a solo developer can implement from it: schemas, route names, state machines, thresholds, algorithms.
- Return a final message of at most 150 words: what you wrote, files, and any decision conflicts or open questions you hit.
