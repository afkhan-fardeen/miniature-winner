# Klyroo Sentinel

Storefront-only Shopify monitoring SaaS by Klyroo (formerly named Klyroo Watch). Brand, hosts and naming live in `src/config/brand.ts`; the brand guide is `docs/brand.md`; regenerate brand assets with `pnpm brand:build`. Plan: `docs/plan/` (read-only). Astryx spike result: `docs/phase0-astryx.md`.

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

## Cron schedule (Hobby vs Pro)

`vercel.json` uses a daily tick (`0 6 * * *`) because Vercel Hobby rejects any cron that runs more than once per day. The architecture (docs/plan/02-architecture.md) needs a per-minute tick: after upgrading to Vercel Pro, change the schedule to `* * * * *`.
