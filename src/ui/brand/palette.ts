/**
 * Resolved hex values of the CSS tokens in src/app/globals.css, for documentation, the brand page and
 * the contrast unit test. Keep in sync with the light-dark() pairs there.
 */
export type Pair = { light: string; dark: string };

export const PALETTE = {
  bg: { light: '#f1f1ed', dark: '#0e0f12' },
  surface: { light: '#ffffff', dark: '#17181c' },
  surface2: { light: '#f7f7f4', dark: '#1d1e23' },
  ink: { light: '#17171a', dark: '#f2f1ee' },
  ink2: { light: '#4d4d55', dark: '#b4b4bc' },
  ink3: { light: '#6b6b74', dark: '#8f8f99' },
  accent: { light: '#3a36d6', dark: '#8f8dff' },
  accentFill: { light: '#3a36d6', dark: '#5b58ee' },
  accentSoft: { light: '#ecebff', dark: '#1f2048' },
  critFg: { light: '#b42318', dark: '#ffa79e' },
  critBg: { light: '#fdecea', dark: '#3a1714' },
  crit: { light: '#d92d20', dark: '#ff6b5e' },
  warnFg: { light: '#8a5000', dark: '#f6cb7a' },
  warnBg: { light: '#fff3d9', dark: '#342509' },
  warn: { light: '#c47400', dark: '#f2b13e' },
  infoFg: { light: '#0a5a8a', dark: '#92cff4' },
  infoBg: { light: '#e3f1fa', dark: '#0f2a3a' },
  info: { light: '#1b84c4', dark: '#54b0ea' },
  okFg: { light: '#17673a', dark: '#86dba9' },
  okBg: { light: '#e3f5ea', dark: '#10301d' },
  ok: { light: '#2a9d57', dark: '#4ccf84' },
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
  { name: 'Body text on page', fg: 'ink', bg: 'bg', min: 4.5 },
  { name: 'Body text on card', fg: 'ink', bg: 'surface', min: 4.5 },
  { name: 'Secondary text on card', fg: 'ink2', bg: 'surface', min: 4.5 },
  { name: 'Tertiary text on card', fg: 'ink3', bg: 'surface', min: 4.5 },
  { name: 'Link and accent on card', fg: 'accent', bg: 'surface', min: 4.5 },
  { name: 'Critical badge text', fg: 'critFg', bg: 'critBg', min: 4.5 },
  { name: 'Warning badge text', fg: 'warnFg', bg: 'warnBg', min: 4.5 },
  { name: 'Info badge text', fg: 'infoFg', bg: 'infoBg', min: 4.5 },
  { name: 'Success badge text', fg: 'okFg', bg: 'okBg', min: 4.5 },
  { name: 'Accent text on accent tint', fg: 'accent', bg: 'accentSoft', min: 4.5 },
  { name: 'Critical mark on card (icons, bars)', fg: 'crit', bg: 'surface', min: 3 },
  { name: 'Warning mark on card', fg: 'warn', bg: 'surface', min: 3 },
  { name: 'Info mark on card', fg: 'info', bg: 'surface', min: 3 },
  { name: 'Success mark on card', fg: 'ok', bg: 'surface', min: 3 },
];
