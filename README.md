# Klyroo Watch

Storefront-only Shopify monitoring SaaS. Plan: `docs/plan/` (read-only). Astryx spike result: `docs/phase0-astryx.md`.

## Dev commands

```bash
pnpm install
cp .env.example .env.local   # placeholders only
pnpm dev                     # http://localhost:3000, spike at /spike
pnpm typecheck
pnpm lint && pnpm format:check
pnpm test                    # Vitest
pnpm build && pnpm test:e2e  # Playwright (run `pnpm exec playwright install chromium` once)
```

## Layout

`src/app` routes, `src/lib/{db,fetcher,engine,notifications,billing,auth}` domain modules, `src/ui` the only place Astryx may be imported, `supabase/migrations`, `tests/{unit,e2e,fixtures}`.
Internal routes `/api/internal/tick` and `/api/internal/worker` return 501 behind a bearer-token check.
