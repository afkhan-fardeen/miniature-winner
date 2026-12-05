---
version: alpha
name: Hoplite
description: A bright, editorial SaaS system with crisp neutral surfaces, sharp typography, and a warm-to-cool accent glow.
colors:
  primary: '#1A1A1A'
  primary-contrast: '#F2F2F0'
  secondary: '#FFFFFF'
  tertiary: '#FF3616'
  neutral: '#EAEAEA'
  surface: '#FFFFFF'
  on-surface: '#1A1A1A'
  muted: '#6B6B6B'
  border: '#12121233'
  success: '#2E8B57'
  error: '#D92D20'
typography:
  headline-display:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, system-ui, sans-serif'
    fontSize: 64px
    fontWeight: 400
    lineHeight: 77px
    letterSpacing: '-0.56px'
  headline-lg:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, system-ui, sans-serif'
    fontSize: 47px
    fontWeight: 400
    lineHeight: 68px
    letterSpacing: '-0.64px'
  headline-md:
    fontFamily: 'Geist, Geist Fallback, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 34px
    fontWeight: 400
    lineHeight: 41px
    letterSpacing: '-0.16px'
  headline-sm:
    fontFamily: 'Geist, Geist Fallback, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 25px
    fontWeight: 400
    lineHeight: 30px
    letterSpacing: '0px'
  body-lg:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, system-ui, sans-serif'
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: '0px'
  body-md:
    fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, system-ui, sans-serif'
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: '0px'
  body-sm:
    fontFamily: 'Geist, Geist Fallback, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: '0px'
  label-lg:
    fontFamily: 'Geist, Geist Fallback, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: '0px'
  label-md:
    fontFamily: 'Geist, Geist Fallback, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: '0px'
  label-sm:
    fontFamily: 'Geist Mono, Geist, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: '0px'
  code-md:
    fontFamily: 'Geist Mono, Geist, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif'
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: '0px'
rounded:
  none: 0px
  sm: 4px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
spacing:
  xs: 6px
  sm: 16px
  md: 28px
  lg: 48px
  xl: 96px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.primary-contrast}'
    typography: '{typography.label-lg}'
    rounded: '{rounded.lg}'
    padding: '13px 16px'
    height: '40px'
  button-secondary:
    backgroundColor: '{colors.secondary}'
    textColor: '{colors.on-surface}'
    typography: '{typography.label-lg}'
    rounded: '{rounded.lg}'
    padding: '13px 16px'
    height: '40px'
  button-link:
    backgroundColor: 'transparent'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.none}'
    padding: '0px'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    rounded: '{rounded.lg}'
    padding: '20px'
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-surface}'
    typography: '{typography.body-sm}'
    rounded: '{rounded.md}'
    padding: '12px 14px'
  chip:
    backgroundColor: '#F3F3F3'
    textColor: '{colors.on-surface}'
    typography: '{typography.label-md}'
    rounded: '{rounded.full}'
    padding: '6px 10px'
  badge-accent:
    backgroundColor: '{colors.tertiary}'
    textColor: '{colors.secondary}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: '4px 8px'
---

# Hoplite

## Overview

Hoplite feels like a polished, founder-led SaaS product: fast, technical, and confident without becoming cold. The page balances spacious editorial hero treatment with compact product UI previews, which gives it both marketing clarity and operational credibility. Visually, it leans light and airy, then punctuates the interface with a strong dark action color and a vivid orange-red accent.

## Colors

- **Primary (#1A1A1A):** Deep ink for headlines, navigation, primary buttons, key UI chrome. Strongest contrast; anchors the bright canvas.
- **Secondary (#FFFFFF):** Clean white for surfaces, cards, UI panels. Shadows and borders do the separation.
- **Tertiary (#FF3616):** High-energy orange-red accent used sparingly for emphasis, badges, branded moments. Signals momentum, not decoration.
- **Neutral (#EAEAEA):** Soft light gray for the overall background and subtle framing. Paper-like.
- **On-surface (#1A1A1A):** Default text and icon colour on white surfaces.
- **Primary contrast (#F2F2F0):** Off-white text on dark buttons and dark treatments.
- **Border (#12121233):** Translucent near-black stroke for light dividers and control edges.
- **Muted (#6B6B6B):** Subdued gray for secondary metadata, helper text, less prominent labels.
- **Success (#2E8B57):** Restrained green for completion, checks, positive status.
- **Error (#D92D20):** Clear danger colour for destructive or invalid states. Reserved for true exceptions so the brand accent stays special.

## Typography

System sans for marketing copy, Geist for interface text, Geist Mono for code and identifiers. Hero and large headings use the system stack with generous size and negative letter-spacing. Smaller UI labels and navigation use Geist. Headlines are light in weight (400), large, tightly tracked: `headline-display` and `headline-lg` for hero statements and section openers; `headline-md` and `headline-sm` for product titles, panel headings and compact feature headings. Body: `body-lg` hero subcopy and lead paragraphs; `body-md` and `body-sm` standard interface prose, metadata, fine print. Labels: `label-lg` default button and navigation; `label-md` chips, tabs, status badges; `label-sm` and `code-md` identifiers, counts, technical references. Uppercase is not a defining feature: sentence case and natural rhythm. Letter-spacing nearly neutral; only the largest headings tightened.

## Layout

Wide, marketing-first composition with a centred column and generous outer breathing room. Hero content left-aligned in a broad container while the product screenshot composition expands outward and overlaps into the open background. Sections spacious, with large vertical gaps. Spacing scale: `xs` compact internal gaps; `sm` standard component padding and card internals; `md` grouping blocks within panels; `lg` and `xl` section separation and hero breathing room. Cards leave room for stacked metadata, lists, controls. Marketing copy can use wide line lengths; product surfaces should be denser and more information-rich.

## Elevation & Depth

Subtle shadows, bright borders, layered tonal contrast; no heavy volumetric effects. Flat light page background; cards and buttons get soft shadows to float above the canvas. Strongest depth only for primary actions and the product mockup containers. Avoid dramatic blur or dark drop shadows. Use thin translucent borders, light inset highlights on primary controls, soft outer shadows for cards and floating surfaces, contrast between white surfaces and the neutral background.

## Shapes

Gently rounded, not pill-heavy. `rounded.lg` 12px is the main interactive radius (buttons, cards, input-like surfaces). `rounded.md` and `rounded.sm` for denser utilities. `rounded.full` for chips, badges, compact status pills. Architectural and tidy.

## Components

- `button-primary`: dark filled, `colors.primary` background, `colors.primary-contrast` text, 40px height, 13px/16px padding. Main conversion action.
- `button-secondary`: white filled, same sizing and radius, lighter visual weight.
- `button-link`: minimal inline, transparent, unboxed, underlined.
  Primary and secondary sit side by side with noticeable separation; primary always dominant. Hover deepens or slightly lifts the control; no new colours outside the palette.
- Cards: white surface, 12px radius, soft shadow; compact content with clear hierarchy and subtle dividers; may hold dense product information but never crowded.
- Inputs: calm utility surfaces, white base, modest radius, 14px text; borders very soft or implicit inside panels.
- Chips and badges: small, rounded, restrained. `chip` for tabs, filters, metadata pills. `badge-accent` for energetic product markers, counts, branded status labels; short text.
- Technical text, file names, code: monospace via `label-sm` or `code-md`.

## Do's and Don'ts

- Do keep the page bright, spacious, editorial, with strong hierarchy from hero headline to supporting copy.
- Do use dark primary actions sparingly so they stand out against white and neutral surfaces.
- Do preserve the 12px rounded-corner language for most cards and buttons.
- Do use soft shadows and translucent borders for depth instead of heavy outlines or dramatic glows.
- Don't introduce saturated extra colours beyond the orange-red accent and restrained status colours.
- Don't make headings bold or condensed; the brand relies on light-weight, expansive typography.
- Don't crowd panels with too many dividers or dense UI chrome.
- Don't turn chips, tabs or buttons into pill-heavy, bubbly forms unless the component specifically calls for `rounded.full`.
