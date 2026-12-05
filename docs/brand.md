## Klyroo Watch brand guide

Klyroo Watch looks like a calm, light, airy ops console for merchants: near-white surfaces with hairline borders, thin refined type, one ultramarine accent used sparingly, dense and readable data. Light is the default regardless of OS; System and Dark are opt-in through the theme toggle (stored in `localStorage` key `kw-theme`, applied before first paint by `ThemeScript`). The living version of this guide is `/dev/brand-style` (blocked in production like `/dev/ui`); tokens live in `src/app/globals.css`.

### Logo

| Item                | Rule                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mark                | A lens ring open at the upper right with a sweep hand and centre dot. Reads as a radar sweep over a storefront and as a clock hand. Three shapes, holds at 16 px |
| Wordmark            | "Klyroo" in Inter 500, "Watch" in Inter 300                                                                                                                      |
| Parent relationship | Klyroo is the parent, Watch the product. Footers and the auth panel add the line "A Klyroo product."                                                             |
| Variants            | Tile (accent tile, white glyph), glyph (currentColor, mono and dark use), reverse (`#f2f1ee`)                                                                    |
| Files               | `public/icon.svg`, `public/brand/logo-light.svg`, `logo-dark.svg`, `logo-mark-mono.svg`, `logo-mark-reverse.svg`; React: `Logo`, `LogoMark` from `@/ui`          |
| Minimum size        | Mark 16 px, lockup 96 px wide. Clear space equals the centre dot's height on every side                                                                          |
| Never               | Stretch, recolour, outline, add effects, or place the tile on a background close to `#3a36d6`                                                                    |

### Favicons, manifest and share images

| Asset                      | Path                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| SVG icon                   | `public/icon.svg`                                                                                        |
| ICO (16, 32)               | `public/favicon.ico`                                                                                     |
| PNG 192, 512, maskable 512 | `public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`                                           |
| Apple touch icon (180)     | `public/apple-touch-icon.png`                                                                            |
| Web manifest               | `public/site.webmanifest` (theme colour `#3a36d6`)                                                       |
| Theme colour               | `viewport.themeColor` in `src/app/layout.tsx`, `#fafaf8` (light default)                                 |
| Share images 1200 by 630   | `public/og/default.png`, `home.png`, `pricing.png`, wired through Next metadata (`openGraph`, `twitter`) |

### Colour

Values are light then dark. Every token is a `light-dark()` pair; `color-scheme` on `<html>` picks the side. Light is the default; Dark and System are opt-in via `data-kw-theme`, set before first paint by `ThemeScript`.

| Token                    | Light                             | Dark                              | Use                         |
| ------------------------ | --------------------------------- | --------------------------------- | --------------------------- |
| `--kw-bg`                | `#fafaf8`                         | `#0e0f12`                         | Page                        |
| `--kw-surface`           | `#ffffff`                         | `#17181c`                         | Cards                       |
| `--kw-ink` / `-2` / `-3` | `#0f0f12` / `#3a3a42` / `#55555e` | `#f2f1ee` / `#b4b4bc` / `#8f8f99` | Text                        |
| `--kw-accent`            | `#3a36d6`                         | `#8f8dff`                         | Links, focus, key marks     |
| `--kw-accent-fill`       | `#3a36d6`                         | `#5b58ee`                         | Primary button (white text) |
| Critical fg / bg / mark  | `#b42318` / `#fdecea` / `#d92d20` | `#ffa79e` / `#3a1714` / `#ff6b5e` | Severity Critical           |
| Warning fg / bg / mark   | `#8a5000` / `#fff3d9` / `#c47400` | `#f6cb7a` / `#342509` / `#f2b13e` | Severity Warning            |
| Info fg / bg / mark      | `#0a5a8a` / `#e3f1fa` / `#1b84c4` | `#92cff4` / `#0f2a3a` / `#54b0ea` | Severity Info               |
| Success fg / bg / mark   | `#17673a` / `#e3f5ea` / `#2a9d57` | `#86dba9` / `#10301d` / `#4ccf84` | Resolved, healthy           |

Contrast is enforced by `tests/unit/ui/brand.test.ts`: 4.5:1 for text pairs, 3:1 for marks, both themes. The rendered ratios are on the brand page. Semantic colours are reserved for severity and state, and always ship with an icon and a text label.

### Type

| Role   | Face                               | Notes                                                                                                                                                           |
| ------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Family | Inter variable (optical size axis) | One family for everything. Body 300, UI labels 400, headings 300 with tight tracking (-0.02em to -0.04em). 500 is the maximum, for tiny labels and the wordmark |
| Mono   | System monospace                   | Paths, record values, kind tags                                                                                                                                 |

Self-hosted with `next/font/google` (downloaded at build, served from `/_next/static`), `font-display: swap`, size-adjusted fallback, one font file. Tabular numerals everywhere data appears.

### Spacing, radius, elevation, motion

| Token                            | Values                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Spacing `--kw-s1` to `s8`        | 4, 8, 12, 16, 24, 32, 48, 72 px                                                                                                                  |
| Radius `--kw-r-sm` to `xl`       | 6, 10, 14, 22 px                                                                                                                                 |
| Elevation `--kw-shadow-1` to `3` | Card, raised, floating preview                                                                                                                   |
| Focus                            | 2 px accent outline, 2 px offset; inputs add a 3 px soft ring                                                                                    |
| Motion                           | 120 to 260 ms, `cubic-bezier(0.2, 0.7, 0.2, 1)`. Page rise, skeleton shimmer, beacon pulse, feed stagger. Removed under `prefers-reduced-motion` |

### Iconography

One custom set in `src/ui/brand/Icon.tsx`: 24 px grid, 1.75 px stroke, round caps and joins. Check kinds are `url`, `img`, `prs`, `rdr`, `seo`. Severities use distinct silhouettes: octagon (Critical), triangle (Warning), circle (Info). Icons are `aria-hidden`; a text label always accompanies them.

### Illustration

`Illustration` in `src/ui/brand/Illustration.tsx` has six spot drawings: `clear`, `empty`, `scanning`, `nomatch`, `error`, `notfound`. They share the storefront and lens language, use only brand tokens and are decorative. Use them in empty states, error boundaries and the 404 page.

### Email tokens

`src/ui/brand/email-tokens.ts` exports plain hex values (light and dark), font stacks, radius and width for transactional email. Email code imports from there instead of copying colours.

### Voice and tone

Plain, calm, specific. Say what changed, where, since when and what to check. Sentence case. No hype, no exclamation marks, no emoji, no blame. No claims we cannot show: no customer logos, awards or metrics in marketing.

| Say                                                                    | Avoid                               |
| ---------------------------------------------------------------------- | ----------------------------------- |
| `[Critical] /products/black-leggings returns 404 on example.com`       | "Uh-oh! Something went wrong!"      |
| "No open issues. Last checked 4 minutes ago."                          | "Supercharge your store with AI"    |
| "We couldn't save your settings. Check your connection and try again." | "You forgot to verify your domain"  |
| "Klyroo only reads public pages. We never ask for store access."       | "Trusted by thousands of merchants" |
