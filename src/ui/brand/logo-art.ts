/**
 * Klyroo Sentinel logo geometry. Pure data plus string builders with no imports, so the React
 * components (src/ui/brand/Logo.tsx) and the export script (scripts/brand/build.mjs) draw from one
 * source and can never drift apart.
 *
 * Symbol: a 32 unit rounded tile with one round dot (a pulse). Two shapes: it holds at 16 px and
 * works in one colour.
 * Wordmark: hand-built monoline geometric letters (no font dependency), round caps and joins.
 */

export const BRAND_COLOR = {
  ink: '#1A1A1A',
  paper: '#F2F2F0',
  accent: '#FF3616',
  white: '#FFFFFF',
} as const;

/** Tile with a rounded corner radius of 9 on a 32 grid (12 px at 40 px, matching Hoplite 12 px). */
export const TILE_D = 'M9 0H23A9 9 0 0 1 32 9V23A9 9 0 0 1 23 32H9A9 9 0 0 1 0 23V9A9 9 0 0 1 9 0Z';
/** Almond aperture, centred, cut out of the tile with the even-odd rule. */
export const EYE_D = 'M16 9.5A6.5 6.5 0 1 1 16 22.5A6.5 6.5 0 1 1 16 9.5Z';
export const PUPIL = { cx: 16, cy: 16, r: 6.5 } as const;

export type SymbolColors = { tile: string; pupil: string };
export const SYMBOL_COLORS = {
  /** On light surfaces. */
  light: { tile: BRAND_COLOR.ink, pupil: BRAND_COLOR.accent },
  /** On dark surfaces. */
  dark: { tile: BRAND_COLOR.paper, pupil: BRAND_COLOR.accent },
  /** One colour, ink. */
  monoInk: { tile: BRAND_COLOR.ink, pupil: BRAND_COLOR.ink },
  /** One colour, white (reverse). */
  monoWhite: { tile: BRAND_COLOR.white, pupil: BRAND_COLOR.white },
} as const satisfies Record<string, SymbolColors>;
export type SymbolVariant = keyof typeof SYMBOL_COLORS;

/** Inner markup of the symbol on a 32 by 32 grid. */
export function symbolInner(c: SymbolColors): string {
  // A solid tile with one round dot: a pulse, nothing more. One-colour variants cut the dot out.
  return (
    `<path fill="${c.tile}" fill-rule="evenodd" d="${TILE_D}${EYE_D}"/>` +
    (c.pupil === c.tile
      ? ''
      : `<circle fill="${c.pupil}" cx="${PUPIL.cx}" cy="${PUPIL.cy}" r="${PUPIL.r}"/>`)
  );
}

/* ------------------------------------------------------------------ wordmark glyphs */
/** Glyph grid: cap and ascender top 0, x-height top 4, baseline 14, descender 18. `w` is the advance of the letter body. */
type Glyph = { w: number; d: string };
const O = 'M5 4A5 5 0 1 1 5 14A5 5 0 1 1 5 4Z';
const GLYPHS: Record<string, Glyph> = {
  K: { w: 10.5, d: 'M0 0V14M10.5 0L0 8.8M3.7 6.6L10.5 14' },
  S: {
    w: 9.4,
    d: 'M9 2.4Q8 0 4.8 0Q1 0 1 3.5Q1 6 4.8 6.9Q9.4 8 9.4 10.5Q9.4 14 4.7 14Q1.4 14 0.1 11.6',
  },
  l: { w: 0, d: 'M0 0V14' },
  i: { w: 0, d: 'M0 4V14M0 0.6H0.01' },
  t: { w: 6.4, d: 'M2.6 0.8V10.8Q2.6 14 5.8 14H6.4M-0.4 4.2H6.2' },
  n: { w: 9, d: 'M0 4V14M0 8.2Q0.2 4 4.6 4Q9 4 9 8.6V14' },
  u: { w: 9, d: 'M9 14V4M9 9.8Q8.8 14 4.4 14Q0 14 0 9.4V4' },
  o: { w: 10, d: O },
  c: { w: 9, d: 'M9 6A5 5 0 1 0 9 12' },
  e: { w: 10, d: 'M0 9H10A5 5 0 1 0 8.54 12.54' },
  a: { w: 10, d: `${O}M10 4V14` },
  d: { w: 10, d: `${O}M10 0V14` },
  p: { w: 10, d: `${O}M0 4V18` },
  r: { w: 6.4, d: 'M0 4V14M0 8.4Q0.6 4 6.4 4' },
  y: { w: 10, d: 'M0 4L5 14M10 4L4.2 16.4Q3.2 18.2 1 18.2' },
  ' ': { w: 4.6, d: '' },
};
const GAP = 3.6;

export type WordmarkPart = { text: string; strokeWidth: number };
export type Wordmark = { d: string; strokeWidth: number }[];

/**
 * Lay out text as stroked paths. `size` is the cap height in output units. Returns one path per part
 * (each with its own stroke width) plus the total advance width and the vertical extent.
 */
export function wordmark(
  parts: WordmarkPart[],
  size: number,
  x0 = 0,
  y0 = 0,
): { paths: { d: string; strokeWidth: number }[]; width: number; descender: number } {
  const s = size / 14;
  let pen = x0;
  const paths: { d: string; strokeWidth: number }[] = [];
  for (const part of parts) {
    let d = '';
    for (const ch of part.text) {
      const g = GLYPHS[ch];
      if (!g) throw new Error(`No glyph for "${ch}"`);
      if (g.d) d += translate(g.d, pen, y0, s);
      pen += (g.w + GAP) * s;
    }
    paths.push({ d, strokeWidth: part.strokeWidth * s });
  }
  return { paths, width: pen - GAP * s - x0, descender: 4.2 * s };
}

/** Apply scale then translate to a path made only of absolute M L H V Q A Z commands. */
function translate(d: string, tx: number, ty: number, s: number): string {
  const tokens = d.match(/[MLHVQAZ]|-?\d*\.?\d+/g) ?? [];
  let out = '';
  let cmd = '';
  let i = 0;
  const num = () => Number(tokens[i++]);
  const f = (n: number) => String(Math.round(n * 100) / 100);
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (/[MLHVQAZ]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'Z') out += 'Z';
      continue;
    }
    switch (cmd) {
      case 'M':
      case 'L':
        out += `${cmd}${f(num() * s + tx)} ${f(num() * s + ty)}`;
        break;
      case 'H':
        out += `H${f(num() * s + tx)}`;
        break;
      case 'V':
        out += `V${f(num() * s + ty)}`;
        break;
      case 'Q':
        out += `Q${f(num() * s + tx)} ${f(num() * s + ty)} ${f(num() * s + tx)} ${f(num() * s + ty)}`;
        break;
      case 'A': {
        const r1 = num() * s;
        const r2 = num() * s;
        const rot = num();
        const la = num();
        const sw = num();
        out += `A${f(r1)} ${f(r2)} ${rot} ${la} ${sw} ${f(num() * s + tx)} ${f(num() * s + ty)}`;
        break;
      }
      default:
        i++;
    }
    // implicit repeat of the same command (Q with several pairs) is handled by the loop re-entering with `cmd`.
    if (cmd === 'M' && i < tokens.length && !/[MLHVQAZ]/.test(tokens[i]!)) cmd = 'L';
  }
  return out;
}

/* ------------------------------------------------------------------ lockups */
export const WEIGHT = { parent: 2, product: 1.5, small: 1.5 } as const;

export type LockupKind = 'symbol' | 'horizontal' | 'stacked' | 'wordmark' | 'parent' | 'endorsed';

export type LockupColors = SymbolColors & { text: string; muted: string };
export const LOCKUP_COLORS = {
  light: { ...SYMBOL_COLORS.light, text: BRAND_COLOR.ink, muted: '#5E5E5E' },
  dark: { ...SYMBOL_COLORS.dark, text: BRAND_COLOR.paper, muted: '#9A9A97' },
  monoInk: { ...SYMBOL_COLORS.monoInk, text: BRAND_COLOR.ink, muted: BRAND_COLOR.ink },
  monoWhite: { ...SYMBOL_COLORS.monoWhite, text: BRAND_COLOR.white, muted: BRAND_COLOR.white },
} as const satisfies Record<SymbolVariant, LockupColors>;

type Built = { w: number; h: number; inner: string };

const strokeG = (paths: { d: string; strokeWidth: number }[], color: string): string =>
  paths
    .map(
      (p) =>
        `<path d="${p.d}" fill="none" stroke="${color}" stroke-width="${Math.round(p.strokeWidth * 100) / 100}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');

const PRODUCT_PARTS = (): WordmarkPart[] => [
  { text: 'Klyroo', strokeWidth: WEIGHT.parent },
  { text: ' Sentinel', strokeWidth: WEIGHT.product },
];

/** Build the inner markup and size of a lockup. Padding is not included; see clear space in docs/brand.md. */
export function buildLockup(kind: LockupKind, c: LockupColors): Built {
  switch (kind) {
    case 'symbol':
      return { w: 32, h: 32, inner: symbolInner(c) };
    case 'wordmark': {
      const m = wordmark(PRODUCT_PARTS(), 20, 1, 1 + 2);
      const [a, b] = m.paths;
      return {
        w: Math.ceil(m.width + 2),
        h: 20 + 8,
        inner: strokeG([a!], c.text) + strokeG([b!], c.text),
      };
    }
    case 'parent': {
      const m = wordmark([{ text: 'Klyroo', strokeWidth: WEIGHT.parent }], 20, 1.5, 3);
      return { w: Math.ceil(m.width + 3), h: 28, inner: strokeG(m.paths, c.text) };
    }
    case 'horizontal': {
      const m = wordmark(PRODUCT_PARTS(), 16, 44, 8);
      const [a, b] = m.paths;
      return {
        w: Math.ceil(44 + m.width + 1),
        h: 32,
        inner: `<g>${symbolInner(c)}</g>` + strokeG([a!], c.text) + strokeG([b!], c.text),
      };
    }
    case 'stacked': {
      const m = wordmark(PRODUCT_PARTS(), 16, 0, 0);
      const w = Math.ceil(m.width + 4);
      const x = (w - 32) / 2;
      const m2 = wordmark(PRODUCT_PARTS(), 16, (w - m.width) / 2, 50);
      const [a, b] = m2.paths;
      return {
        w,
        h: 72,
        inner:
          `<g transform="translate(${x} 0)">${symbolInner(c)}</g>` +
          strokeG([a!], c.text) +
          strokeG([b!], c.text),
      };
    }
    case 'endorsed': {
      // Product lockup with the line "a Klyroo product" beneath the wordmark.
      const m = wordmark(PRODUCT_PARTS(), 16, 44, 4);
      const [a, b] = m.paths;
      const e = wordmark(
        [{ text: 'a Klyroo product', strokeWidth: WEIGHT.small }],
        6.4,
        44.5,
        28.6,
      );
      return {
        w: Math.ceil(44 + m.width + 1),
        h: 40,
        inner:
          `<g transform="translate(0 2)">${symbolInner(c)}</g>` +
          strokeG([a!], c.text) +
          strokeG([b!], c.text) +
          strokeG(e.paths, c.muted),
      };
    }
  }
}

/** A standalone SVG document string. `pad` adds clear space on every side in grid units. */
export function lockupSvg(
  kind: LockupKind,
  variant: SymbolVariant,
  { pad = 0, title, background }: { pad?: number; title?: string; background?: string } = {},
): string {
  const b = buildLockup(kind, LOCKUP_COLORS[variant]);
  const W = b.w + pad * 2;
  const H = b.h + pad * 2;
  const label = title ?? 'Klyroo Sentinel';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}">` +
    `<title>${label}</title>` +
    (background ? `<rect width="${W}" height="${H}" fill="${background}"/>` : '') +
    `<g transform="translate(${pad} ${pad})">${b.inner}</g></svg>`
  );
}
