## Klyroo Sentinel brand guide

Klyroo Sentinel is a storefront monitor for Shopify merchants. Klyroo is the parent company (useklyroo.com); Sentinel is one of several Klyroo apps. The visual language is **Hoplite** (`docs/design/hoplite-spec.md`): a bright, editorial system with ink `#1A1A1A`, white surfaces on a `#EAEAEA` canvas, light-weight headlines, 12 px radius, soft shadows and translucent borders, with one orange-red accent `#FF3616` used sparingly. Light is the default regardless of OS; System and Dark are opt-in through the theme toggle (`localStorage` key `kw-theme`, applied before first paint by `ThemeScript`). The living guide is `/dev/brand-style` (blocked in production like `/dev/ui`); tokens live in `src/app/globals.css` (names keep the historical `--kw-` prefix) and `src/ui/brand/palette.ts`.

### Naming

| Rule                    | Detail                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| Product name            | Always **Klyroo Sentinel**: first mention, titles, metadata, email subjects and headings                       |
| Second mention          | **Sentinel**, in the same piece of copy                                                                        |
| Company                 | **Klyroo** means the company only. "Sentinel is a Klyroo product."                                             |
| Never                   | Klyroo Watch (retired), KlyrooSentinel in prose, "the Sentinel", "Klyroo's Sentinel", Sentinel by Klyroo       |
| Crawler                 | User agent `KlyrooSentinel/1.0 (+<marketing host>/bot)`                                                        |
| Single source of config | `src/config/brand.ts`: product and company names, tagline, support address, hosts, bot URL and user agent      |
| Hosts                   | `NEXT_PUBLIC_MARKETING_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_PARENT_URL`. Moving hosts is config plus DNS. |

### Logo

The symbol is the lookout: a rounded tile (the shop window, the shield) with an almond aperture cut out and a pupil inside. Three shapes, so it holds at 16 px and in one colour. The pupil is the only place the accent appears in the logo. The wordmark is hand-built monoline geometric lettering (no font dependency): "Klyroo" at the heavier stroke, "Sentinel" one weight lighter. All geometry is in `src/ui/brand/logo-art.ts`; React components, exported files and share images draw from it.

| Lockup     | Use                                                         | Files (`public/brand/svg/<name>-<variant>.svg`, PNG in `public/brand/png`) |
| ---------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| Symbol     | Favicon, avatar, app icon, under 32 px                      | `symbol-*` (PNG 16, 32, 48, 64, 128, 256, 512, 1024)                       |
| Horizontal | Default logo: headers, emails, docs                         | `horizontal-*` (PNG 256 to 2048 wide)                                      |
| Stacked    | Square and narrow placements, social avatars with name      | `stacked-*`                                                                |
| Wordmark   | Text-only contexts                                          | `wordmark-*`                                                               |
| Parent     | The Klyroo company mark                                     | `klyroo-*`                                                                 |
| Endorsed   | Footers, auth panel, partner placements: "a Klyroo product" | `endorsed-*`                                                               |

Variants: `light` (for light surfaces), `dark` (paper tile, for dark surfaces), `mono-ink` and `mono-white` (one colour, for photos, stamps, accent backgrounds). React: `Logo`, `LogoMark`, `LogoStacked`, `Wordmark`, `ParentWordmark`, `EndorsedLogo` from `@/ui`; variant `auto` (default) follows the theme, `mono` uses `currentColor`.

**Clear space.** On every side, at least the pupil diameter: 0.28 of the symbol height (about 9 px on a 32 px symbol).

**Minimum size.** Symbol 16 px. Horizontal lockup 24 px high (about 190 px wide). Stacked 48 px high. Endorsed 40 px high. Below those, use the symbol alone.

**Never.** Stretch, rotate, outline, add shadows or gradients. Recolour the pupil or make the tile the accent colour. Retype the name in another font or change the weights. Place the logo on busy imagery or on a surface below 3:1 contrast. Write the old name.

### App icons, manifest and share images

Everything is generated, reproducibly, by `pnpm brand:build` (`scripts/brand/build.mjs`, uses `sharp` and `next/og` with the bundled Geist). Re-run it after changing the logo art or share copy; the output is deterministic.

| Asset                          | Path                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| Browser icon (adapts to dark)  | `public/icon.svg`                                                                        |
| ICO (16, 32, 48)               | `public/favicon.ico`                                                                     |
| Apple touch icon (180)         | `public/apple-touch-icon.png`                                                            |
| PWA icons                      | `public/icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png`  |
| Web manifest                   | `public/site.webmanifest` (theme colour `#1A1A1A`, background `#EAEAEA`)                 |
| `theme-color` meta             | `viewport.themeColor` in `src/app/layout.tsx`, `#EAEAEA`                                 |
| Share images 1200 by 630       | `public/og/default.png`, `home.png`, `pricing.png`, `company.png` (for useklyroo.com)    |
| Email logo (2x PNG, 251 by 36) | `public/brand/email/logo-horizontal.png`, referenced by `emailLogo` in `email-tokens.ts` |

App icons show the aperture itself (paper eye, orange pupil) on an ink plate; maskable icons keep it inside the 80 percent safe zone.

### Colour

Every token is a `light-dark()` pair; `color-scheme` on `<html>` picks the side. Contrast is enforced by `tests/unit/ui/brand.test.ts`: 4.5:1 for text pairs, 3:1 for marks, both themes, on both card and canvas. The rendered ratios are on `/dev/brand-style`.

| Token                    | Light                             | Dark                              | Use                                                                             |
| ------------------------ | --------------------------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| `--kw-bg` (canvas)       | `#eaeaea`                         | `#0d0d0d`                         | Page                                                                            |
| `--kw-surface`           | `#ffffff`                         | `#171717`                         | Cards, panels                                                                   |
| `--kw-surface-2` / `-3`  | `#f3f3f3` / `#ececec`             | `#1f1f1f` / `#272727`             | Chips, tints, sunk areas                                                        |
| `--kw-line` / `-strong`  | ink 10% / 20%                     | white 10% / 22%                   | Translucent borders and dividers                                                |
| `--kw-ink` / `-2` / `-3` | `#1a1a1a` / `#3f3f3f` / `#5e5e5e` | `#f2f2f0` / `#c4c4c1` / `#9a9a97` | Text (ink-3 is the muted text, 5.4:1 on the canvas)                             |
| `--kw-accent-fill`       | `#1a1a1a`                         | `#f2f2f0`                         | Primary button (label `--kw-on-accent`). Legacy `--kw-accent*` names map to ink |
| `--kw-brand`             | `#ff3616`                         | `#ff3616`                         | Brand accent: marks and fills only (3.6:1 on white)                             |
| `--kw-on-brand`          | `#1a1a1a`                         | `#1a1a1a`                         | Text on the accent (4.8:1). White on the accent fails AA                        |
| `--kw-brand-ink`         | `#c42200`                         | `#ff6a4d`                         | The accent hue as text or hover (5.9:1)                                         |
| Critical fg / bg / mark  | `#9c0f33` / `#fdecef` / `#be1238` | `#ffa3b5` / `#3a1220` / `#ff6b8a` | Severity Critical                                                               |
| Warning fg / bg / mark   | `#7a4700` / `#fff3d9` / `#b86e00` | `#f6cb7a` / `#342509` / `#f2b13e` | Severity Warning                                                                |
| Info fg / bg / mark      | `#0a5a8a` / `#e3f1fa` / `#1b7fbf` | `#92cff4` / `#0f2a3a` / `#54b0ea` | Severity Info                                                                   |
| Success fg / bg / mark   | `#17673a` / `#e3f5ea` / `#2e8b57` | `#86dba9` / `#10301d` / `#4ccf84` | Resolved, healthy                                                               |

Deviations from the Hoplite spec, all for WCAG AA: `muted` is `#5e5e5e` instead of `#6b6b6b` (the spec value is 4.43:1 on the canvas); the accent badge uses ink text instead of white; the spec error `#d92d20` is replaced by a crimson Critical so it cannot be mistaken for the accent; `border` is applied as two translucent strengths.

**Accent versus Critical.** The accent `#FF3616` is orange-red and Critical is crimson `#BE1238` (hue distance enforced by a unit test). Critical always ships with an octagon icon and the word "Critical"; Warning is a triangle, Info a circle. The accent is never used for errors, destructive actions or severity. It appears in: the logo pupil, `BadgeAccent`, link hover, text selection and marketing highlights.

Dark palette: near-black canvas `#0d0d0d`, cards `#171717`, off-white ink `#f2f2f0`, primary button inverted (paper fill, ink label), semantic colours lifted for contrast, the accent unchanged.

### Type

| Role      | Face                                            | Spec                                                                  |
| --------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| Display   | System sans (`-apple-system`, Segoe UI, Roboto) | headline-display 64/77, headline-lg 47/68, weight 400, tight tracking |
| Headings  | Geist                                           | headline-md 34/41, headline-sm 25/30, weight 400                      |
| Long copy | System sans                                     | body-lg 18/28, body-md 16/24                                          |
| Interface | Geist                                           | body-sm 14/20; label-lg 14/20 (500); label-md 12/16 (500)             |
| Code, ids | Geist Mono                                      | label-sm 11/14 (500), code-md 13/18                                   |

Self-hosted with `next/font/google` (Geist and Geist Mono, variable, `font-display: swap`, size-adjusted fallback). Headlines are never bold. Sentence case; tabular numerals wherever data appears.

### Spacing, radius, elevation, motion

| Token                          | Values                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| Hoplite spacing `--kw-space-`  | xs 6, sm 16, md 28, lg 48, xl 96 px                                                     |
| Product grid `--kw-s1` to `s8` | 4, 8, 12, 16, 24, 32, 48, 72 px                                                         |
| Radius                         | sm 4, md 8 (inputs), lg 12 (buttons, cards), xl 16, full (chips, badges)                |
| Elevation `--kw-shadow-1`..`3` | Card, raised, floating preview: soft shadows plus a 6% translucent ring; no heavy blur  |
| Focus                          | 2 px ink outline, 2 px offset; inputs add a 3 px soft ring. Never the accent, never red |
| Motion                         | 120 to 260 ms, `cubic-bezier(0.2, 0.7, 0.2, 1)`. Removed under `prefers-reduced-motion` |

### Components and states

| Component        | Spec                                                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Button primary   | Ink fill, off-white label, 40 px high, 12 px radius, light inset highlight. Hover goes to pure black (white in dark), lifts shadow              |
| Button secondary | White fill, translucent border, soft shadow. Hover tints to surface-2                                                                           |
| Button link      | Unboxed, ink, underlined; hover takes the accent ink                                                                                            |
| Card             | White surface, 12 px radius, soft shadow, 20 px padding                                                                                         |
| Input            | White, 8 px radius, 14 px text, translucent border; focus adds ink border and soft ring; invalid uses Critical colours plus an icon and message |
| Chip             | Pill, `#f3f3f3`, label-md. Tabs, filters, metadata                                                                                              |
| Badge accent     | Pill on `#ff3616`, ink label-sm mono. Counts and markers ("New"). Never an error                                                                |
| States           | Hover deepens or lifts; active presses 1 px; disabled is 55% opacity with `not-allowed`; loading keeps the label and sets `aria-busy`           |

React: `Button` (primary, secondary, ghost, destructive, link), `Card`, `Input`, `Chip`, `BadgeAccent`, `SeverityBadge`, `StatusPill`, `Pill` from `@/ui`. Astryx is imported only inside `src/ui`.

### Iconography

One custom stroke set in `src/ui/brand/Icon.tsx`: 24 px grid, 1.75 px stroke, round caps and joins, `currentColor`. Check kinds: `url`, `img`, `prs`, `rdr`, `seo`. Severities use distinct silhouettes: octagon (Critical), triangle (Warning), circle (Info). Icons are `aria-hidden`; a text label always accompanies them.

### Illustration

`Illustration` has six spot drawings: `clear`, `empty`, `scanning`, `nomatch`, `error`, `notfound`. They share the storefront and lens language, use only brand tokens and are decorative.

### Email

`src/ui/brand/email-tokens.ts` exports plain hex values (light and dark), the system font stack, radius, width and `emailLogo`. `src/emails/index.ts` renders every template on a fixed light layout: canvas background, logo PNG, white card, ink button, footer "Klyroo Sentinel, a Klyroo product". The sender names come from `src/config/brand.ts`.

### Voice and tone

Plain, calm, specific. Say what changed, where, since when and what to check. Sentence case. No hype, no exclamation marks, no emoji, no blame. No claims we cannot show: no customer logos, awards or metrics in marketing.

| Say                                                                    | Avoid                               |
| ---------------------------------------------------------------------- | ----------------------------------- |
| `[Critical] /products/black-leggings returns 404 on example.com`       | "Uh-oh! Something went wrong!"      |
| "No open issues. Last checked 4 minutes ago."                          | "Supercharge your store with AI"    |
| "We couldn't save your settings. Check your connection and try again." | "You forgot to verify your domain"  |
| "Sentinel only reads public pages. We never ask for store access."     | "Trusted by thousands of merchants" |
