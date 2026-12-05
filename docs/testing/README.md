## Testing guide

How to run every test layer for Klyroo Sentinel and what a solo developer must do by hand. Source of truth for cases: docs/plan/09-testing.md.

### Commands

| Command                                                          | What it runs                                                                                                           |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                                                      | Vitest: unit, DB (PGlite with real migrations) and integration (`tests/integration`, fakestore + PGlite + fake Resend) |
| `pnpm test:trace`                                                | Writes docs/testing/traceability.md from plan IDs vs IDs in tests; fails only on a threshold                           |
| `pnpm test:e2e`                                                  | Playwright (smoke and axe); needs a running app                                                                        |
| `pnpm typecheck && pnpm lint && pnpm format:check && pnpm build` | Static gates                                                                                                           |
| `pnpm vitest run --coverage`                                     | Coverage gates (needs `pnpm add -D @vitest/coverage-v8`)                                                               |

Traceability thresholds, all optional environment variables: `TRACE_MIN_COVERAGE`, `TRACE_MIN_CRITICAL`, `TRACE_MAX_MISMATCH`, `TRACE_CRITICAL`, `TRACE_NO_WRITE=1`. Example for CI: `TRACE_MIN_CRITICAL=85 TRACE_MAX_MISMATCH=25 pnpm test:trace`. Default is report only.

### Layout

- `tests/unit/**`: per-module suites; engine suites share `tests/unit/engine/env.ts`.
- `tests/integration/**`: multi-module flows (engine flow, outage handling).
- `tests/fixtures/fakestore`: in-process fake storefront at the fetcher transport seam. Modes: `site-down`, `challenge`.
- `tests/e2e/**`: Playwright.

### Former known gaps (fixed)

- NTF-01: engine alerts now use the versioned `IssueAlertPayloadV1` (`src/lib/notifications/payload.ts`); the drainer selects template and subject. Covered end to end in `tests/integration/engine-flow.test.ts`.
- URL-08: `src/lib/engine/breaker.ts` collapses a site-down sweep into one Critical `SITE.UNREACHABLE` issue. The cross-site global breaker (30% of sites) is still not implemented.

### Quality gates

| Gate                                                 | Status                                                                                                                                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, format                              | scripts exist                                                                                                                                                                                              |
| Coverage 90/85 engine, fetcher, security; 75/70 rest | `@vitest/coverage-v8` installed; run `pnpm vitest run --coverage`. Overall passes (lines 86%, branches 77%); engine/fetcher/security group branches 82% vs 85% fails, so it is not part of `pnpm test` yet |
| Mutation score 80% (Stryker)                         | not set up; run before release on diff engine, issue state machine, SSRF guard                                                                                                                             |
| RLS and SSRF suites 100%                             | covered by `pnpm test`                                                                                                                                                                                     |
| axe, osv-scanner, gitleaks                           | CI workflow (owned elsewhere)                                                                                                                                                                              |

### Exploratory checklist (solo developer)

No second person is available, so replace "someone other than the author" with a 24-hour break and a fresh account on a clean browser profile. Record results in a dated note.

- Sign up with a plus address; read every transactional email in Gmail and Apple Mail, light and dark.
- Add domains with typos, `https://`, a path, uppercase and a non-Shopify site; messages must be clear.
- Verify by DNS TXT and by meta tag; remove each proof and watch the lapse flow.
- Throttle the network during onboarding.
- Edit one product three times in a minute in a test store; check alert sense and tone.
- Use two browsers as two roles; edit URLs to attempt forbidden actions.
- Click every email link while logged out.
- Read each suggested-action text; it must say what to check first.
- Zoom to 200%, keyboard only, then VoiceOver on the Issues page.
- Delete a site mid-scan; no orphan jobs or emails may follow.

### Beta checklist (three weeks)

| When                | Do                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| Week 0              | Add the meta tag to Seissense GCC, Seissense UK and Love Boo; run baselines; classify every issue true or false |
| Week 0              | Create one unlisted test product per store for seeded faults; never break a live product                        |
| Weeks 1 to 3        | Keep a ground-truth sheet: timestamp, store, what changed, expected alert                                       |
| Daily               | Replay fixture scenarios (`site-down`, `flap-5xx`, `redirect-zoo`) against 5 to 10 fake shops                   |
| Weekly (30 minutes) | Review alerts; ticket each false alert; add a regression test with an ID                                        |
| Weekly              | Check request logs for 429s caused by Klyroo, duplicate emails, Sentry errors                                   |

Exit when for 7 days: recall at least 95%, false positives under 2% (max 1 per store per week), median watchlist detection at most 15 minutes, email within 2 minutes (p95), zero 429s caused by Klyroo, zero duplicate emails, no unhandled Sentry errors.

Solo adjustments: the three real stores are the only external reviewers, so keep the ground-truth sheet honest by logging every theme or product change before making it. Gate every real-store seeded fault behind the unlisted test product.
