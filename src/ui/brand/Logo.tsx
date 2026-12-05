import type { SVGProps } from 'react';
import { LOCKUP_COLORS, buildLockup, type LockupColors, type LockupKind } from './logo-art';

/**
 * Klyroo Sentinel logo set. Geometry lives in ./logo-art.ts and is shared with the export script
 * (scripts/brand/build.mjs), so these components and the files in public/brand never drift.
 *
 * Variants:
 * - `auto` (default): follows the theme (ink tile, accent pupil on light; paper tile on dark) via tokens.
 * - `light` / `dark`: fixed colour for a known background.
 * - `mono`: one colour, `currentColor` (also accepts the legacy name `glyph`).
 * - `monoInk` / `monoWhite`: fixed one-colour.
 *
 * Rules (clear space, minimum size, misuse) are in docs/brand.md and on /dev/brand-style.
 */
export type LogoVariant = 'auto' | 'light' | 'dark' | 'mono' | 'monoInk' | 'monoWhite';
type LegacyVariant = 'tile' | 'glyph';

const AUTO: LockupColors = {
  tile: 'var(--kw-ink)',
  pupil: 'var(--kw-brand)',
  text: 'var(--kw-ink)',
  muted: 'var(--kw-ink-3)',
};
const MONO: LockupColors = {
  tile: 'currentColor',
  pupil: 'currentColor',
  text: 'currentColor',
  muted: 'currentColor',
};

function colors(v: LogoVariant | LegacyVariant): LockupColors {
  switch (v) {
    case 'light':
      return LOCKUP_COLORS.light;
    case 'dark':
      return LOCKUP_COLORS.dark;
    case 'monoInk':
      return LOCKUP_COLORS.monoInk;
    case 'monoWhite':
      return LOCKUP_COLORS.monoWhite;
    case 'mono':
    case 'glyph':
      return MONO;
    default:
      return AUTO;
  }
}

type SvgRest = Omit<
  SVGProps<SVGSVGElement>,
  'viewBox' | 'width' | 'height' | 'dangerouslySetInnerHTML' | 'children'
>;

type BaseProps = {
  /** Height of the symbol in px; lockups scale proportionally. */
  size?: number;
  variant?: LogoVariant | LegacyVariant;
  /** Accessible name. Without it the graphic is decorative (hidden from assistive tech). */
  title?: string;
} & SvgRest;

function Art({
  kind,
  symbolHeight,
  size = 28,
  variant = 'auto',
  title,
  ...rest
}: BaseProps & { kind: LockupKind; symbolHeight: number }) {
  const b = buildLockup(kind, colors(variant));
  const scale = size / symbolHeight;
  return (
    <svg
      width={Math.round(b.w * scale * 100) / 100}
      height={Math.round(b.h * scale * 100) / 100}
      viewBox={`0 0 ${b.w} ${b.h}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...rest}
      // Static, trusted geometry from logo-art.ts. No user input reaches this string.
      dangerouslySetInnerHTML={{ __html: b.inner }}
    />
  );
}

/** The symbol alone: the lookout. Holds at 16 px. */
export function LogoMark(props: BaseProps) {
  return <Art kind="symbol" symbolHeight={32} {...props} />;
}

/** Horizontal lockup: symbol plus "Klyroo Sentinel". The default logo. */
export function Logo({
  showParent = false,
  ...props
}: BaseProps & {
  /** Adds the "a Klyroo product" endorsement line (footers, auth panel). Uses the endorsed lockup. */
  showParent?: boolean;
}) {
  return showParent ? (
    <Art kind="endorsed" symbolHeight={32} {...props} />
  ) : (
    <Art kind="horizontal" symbolHeight={32} {...props} />
  );
}

/** Stacked lockup: symbol over the name, for square and narrow placements. `size` is the symbol height. */
export function LogoStacked(props: BaseProps) {
  return <Art kind="stacked" symbolHeight={32} {...props} />;
}

/** Wordmark alone: "Klyroo Sentinel". `size` is the cap height. */
export function Wordmark(props: BaseProps) {
  return <Art kind="wordmark" symbolHeight={20} {...props} />;
}

/** Parent wordmark: "Klyroo". */
export function ParentWordmark(props: BaseProps) {
  return <Art kind="parent" symbolHeight={20} {...props} />;
}

/** Endorsement lockup: the product logo with "a Klyroo product" beneath. */
export function EndorsedLogo(props: BaseProps) {
  return <Art kind="endorsed" symbolHeight={32} {...props} />;
}
