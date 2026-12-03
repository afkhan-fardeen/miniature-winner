## Phase 0: Astryx spike verdict

Verdict: keep Astryx behind the `@/ui` wrapper. Zero of the seven gate criteria failed outright; three were only partly verified (see table). Run 3 Dec 2026 on macOS, Node 24, pnpm 12.

### Versions

| Package                                      | Version                               | Note                                                                                    |
| -------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------- |
| `@astryxdesign/core`, `theme-neutral`, `cli` | 0.7.17 (npm `latest`, pinned exactly) | Brief says v0.1.6; npm shows 0.7.17. Flag to coordinator: the brief's version is stale. |
| `@stylexjs/stylex`                           | 0.19.2                                | Core peer: `^0.19.0`. React peer `>=19`.                                                |
| Next.js / React                              | 16.5.0 / 19.3.1                       | Turbopack is the default bundler.                                                       |
| TypeScript                                   | 5.9 (exact)                           | TS 7.0.2 is current but outside the `eslint-config-next` typescript-eslint peer range.  |

### Gate results

| Check            | Result           | Evidence                                                                                                                                                                                                                                                             |
| ---------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Components exist | Pass             | `dist/` contains Table, TabList/Tab, Badge, Dialog, Toast, Banner, Stepper, Selector, Typeahead (combobox), Pagination, Skeleton, Tooltip, Switch, DropdownMenu (menu), Drawer, SideNav.                                                                             |
| Next.js build    | Partial pass     | `next build` passes with Turbopack (default) and with `--webpack`. Vercel deploy not attempted (no account).                                                                                                                                                         |
| SSR              | Pass             | `/spike` prerenders as static; no console errors or hydration warnings in headless Chromium after load, toast and dialog interaction.                                                                                                                                |
| Dark mode        | Partial pass     | `Theme mode="system"` follows OS with no JS: dark scheme yields white text on first paint with JS blocked. Manual runtime toggle not exercised.                                                                                                                      |
| Layers           | Pass             | CSS Module rule in `@layer product` set `background: rgb(255,0,255)`; computed style confirmed, no `!important`. Layer order declared in `globals.css`.                                                                                                              |
| Accessibility    | Pass with caveat | axe-core 4.14.1 via `@axe-core/playwright`: zero violations on `/spike` with the dialog open. Caveat: `TabList` rendered no `role=tab` or `role=tablist` by default; it is link/button navigation unless `role` is passed. Test a real tabs pattern in the UI phase. |
| Weight           | Pass             | Production CSS gzip: about 51 KB total (45.7 + 4.0 + 1.4 KB), under the 60 KB budget. First-load JS per route not measured (total chunk dir 1.7 MB raw, all routes).                                                                                                 |

Not done: Vercel deploy, per-route first-load JS, contrast audit of severity tints, runtime dark toggle.

### Notes for later agents

- Astryx components needing hooks are already `'use client'`. Wrappers in `src/ui` mark `'use client'` where they pass callbacks.
- `useToast()` needs no provider. A toast body appeared twice in the DOM (visible toast plus live region), so e2e selectors should use `.first()`.
- Table has no row-click prop; put a Link in the main cell.
- ESLint `no-restricted-imports` already bans `@astryxdesign/*` and `@stylexjs/*` outside `src/ui` and `src/app/providers.tsx`.

### Recommendation

Keep Astryx. No fallback to Base UI is implemented because fewer than two checks failed. Revisit if the Vercel deploy or the tabs a11y check fails.
