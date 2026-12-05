/**
 * Resolved hex values of the CSS tokens in src/app/globals.css, for documentation, the brand page and
 * the contrast unit test. Keep in sync with the light-dark() pairs there.
 *
 * Hoplite (docs/design/hoplite-spec.md) adapted for Klyroo Sentinel:
 * - Ink is the primary action colour. The brand orange-red is for brand moments only.
 * - The spec accent #FF3616 reaches 3.6:1 on white, so it is used for marks and fills (never as small
 *   text on light surfaces). Text that needs the accent hue uses `brandInk`; text on an accent fill is ink.
 * - Critical is a crimson, deliberately distinct from the accent, and always ships with an icon and label.
 */
export type Pair = { light: string; dark: string };

export const PALETTE = {
  bg: { light: '#eaeaea', dark: '#0d0d0d' },
  surface: { light: '#ffffff', dark: '#171717' },
  surface2: { light: '#f3f3f3', dark: '#1f1f1f' },
  surface3: { light: '#ececec', dark: '#272727' },
  ink: { light: '#1a1a1a', dark: '#f2f2f0' },
  ink2: { light: '#3f3f3f', dark: '#c4c4c1' },
  ink3: { light: '#5e5e5e', dark: '#9a9a97' },
  primary: { light: '#1a1a1a', dark: '#f2f2f0' },
  onPrimary: { light: '#f2f2f0', dark: '#1a1a1a' },
  brand: { light: '#ff3616', dark: '#ff3616' },
  onBrand: { light: '#1a1a1a', dark: '#1a1a1a' },
  brandInk: { light: '#c42200', dark: '#ff6a4d' },
  brandSoft: { light: '#ffe9e4', dark: '#3a1710' },
  critFg: { light: '#9c0f33', dark: '#ffa3b5' },
  critBg: { light: '#fdecef', dark: '#3a1220' },
  crit: { light: '#be1238', dark: '#ff6b8a' },
  warnFg: { light: '#7a4700', dark: '#f6cb7a' },
  warnBg: { light: '#fff3d9', dark: '#342509' },
  warn: { light: '#b86e00', dark: '#f2b13e' },
  infoFg: { light: '#0a5a8a', dark: '#92cff4' },
  infoBg: { light: '#e3f1fa', dark: '#0f2a3a' },
  info: { light: '#1b7fbf', dark: '#54b0ea' },
  okFg: { light: '#17673a', dark: '#86dba9' },
  okBg: { light: '#e3f5ea', dark: '#10301d' },
  ok: { light: '#2e8b57', dark: '#4ccf84' },
} as const satisfies Record<string, Pair>;

function lum(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** WCAG 2.x contrast ratio between two hex colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text pairs that must reach 4.5:1 (and non-text pairs 3:1) in both themes. */
export const TEXT_PAIRS: {
  name: string;
  fg: keyof typeof PALETTE;
  bg: keyof typeof PALETTE;
  min: number;
}[] = [
  { name: 'Body text on page canvas', fg: 'ink', bg: 'bg', min: 4.5 },
  { name: 'Body text on card', fg: 'ink', bg: 'surface', min: 4.5 },
  { name: 'Secondary text on card', fg: 'ink2', bg: 'surface', min: 4.5 },
  { name: 'Tertiary text on page canvas', fg: 'ink3', bg: 'bg', min: 4.5 },
  { name: 'Tertiary text on card', fg: 'ink3', bg: 'surface', min: 4.5 },
  { name: 'Tertiary text on chip and tint', fg: 'ink3', bg: 'surface2', min: 4.5 },
  { name: 'Tertiary text on sunk surface', fg: 'ink3', bg: 'surface3', min: 4.5 },
  { name: 'Primary button label', fg: 'onPrimary', bg: 'primary', min: 4.5 },
  { name: 'Accent text on card', fg: 'brandInk', bg: 'surface', min: 4.5 },
  { name: 'Accent text on page canvas', fg: 'brandInk', bg: 'bg', min: 4.5 },
  { name: 'Accent text on accent tint', fg: 'brandInk', bg: 'brandSoft', min: 4.5 },
  { name: 'Accent badge label (ink on accent)', fg: 'onBrand', bg: 'brand', min: 4.5 },
  { name: 'Critical badge text', fg: 'critFg', bg: 'critBg', min: 4.5 },
  { name: 'Warning badge text', fg: 'warnFg', bg: 'warnBg', min: 4.5 },
  { name: 'Info badge text', fg: 'infoFg', bg: 'infoBg', min: 4.5 },
  { name: 'Success badge text', fg: 'okFg', bg: 'okBg', min: 4.5 },
  { name: 'Critical text on card', fg: 'critFg', bg: 'surface', min: 4.5 },
  { name: 'Accent mark on card (logo pupil, bars)', fg: 'brand', bg: 'surface', min: 3 },
  { name: 'Critical mark on card (icons, bars)', fg: 'crit', bg: 'surface', min: 3 },
  { name: 'Critical mark on page canvas', fg: 'crit', bg: 'bg', min: 3 },
  { name: 'Warning mark on card', fg: 'warn', bg: 'surface', min: 3 },
  { name: 'Warning mark on page canvas', fg: 'warn', bg: 'bg', min: 3 },
  { name: 'Info mark on card', fg: 'info', bg: 'surface', min: 3 },
  { name: 'Info mark on page canvas', fg: 'info', bg: 'bg', min: 3 },
  { name: 'Success mark on card', fg: 'ok', bg: 'surface', min: 3 },
  { name: 'Success mark on page canvas', fg: 'ok', bg: 'bg', min: 3 },
];
