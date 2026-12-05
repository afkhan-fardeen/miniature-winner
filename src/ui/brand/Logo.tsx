import type { SVGProps } from 'react';

/**
 * Klyroo Watch mark: a lens ring with a sweep hand. The ring is open where the hand points, so it
 * reads as a radar sweep over a storefront and as a clock hand at once. Built from three shapes
 * so it holds at 16 px. Variants: `tile` (accent tile, white glyph), `glyph` (currentColor, for
 * mono use and dark backgrounds).
 */
const RING = 'M22.01 9.99A8.5 8.5 0 1 0 24.5 16'; // 270 degree arc, open at the upper right

export function LogoMark({
  variant = 'tile',
  size = 28,
  title,
  ...rest
}: {
  variant?: 'tile' | 'glyph';
  size?: number;
  title?: string;
} & Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'width' | 'height'>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...rest}
    >
      {variant === 'tile' ? (
        <rect width="32" height="32" rx="9" fill="var(--kw-logo-tile, #3a36d6)" />
      ) : null}
      <g
        fill="none"
        stroke={variant === 'tile' ? '#fff' : 'currentColor'}
        strokeWidth="3"
        strokeLinecap="round"
      >
        <path d={RING} />
        <path d="M16 16 22.2 9.8" />
      </g>
      <circle cx="16" cy="16" r="3" fill={variant === 'tile' ? '#fff' : 'currentColor'} />
    </svg>
  );
}

/** Mark plus wordmark. "Klyroo" is the parent brand; "Watch" is the product and sits one weight lighter. */
export function Logo({
  size = 28,
  variant = 'tile',
  showParent = false,
}: {
  size?: number;
  variant?: 'tile' | 'glyph';
  /** Adds the "by Klyroo" endorsement line used in footers and the brand panel. */
  showParent?: boolean;
}) {
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.32, color: 'inherit' }}
    >
      <LogoMark variant={variant} size={size} />
      <span
        style={{
          fontFamily: 'var(--kw-font-display)',
          fontSize: size * 0.68,
          lineHeight: 1,
          letterSpacing: '-0.02em',
          fontWeight: 800,
          whiteSpace: 'nowrap',
        }}
      >
        Klyroo
        <span style={{ fontWeight: 400, opacity: 0.78 }}> Watch</span>
        {showParent ? <span className="kw-sr-only"> by Klyroo</span> : null}
      </span>
    </span>
  );
}
