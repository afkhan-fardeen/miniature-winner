import type { ReactNode } from 'react';

/**
 * Spot illustrations for empty, error and not-found states. One drawing language: a storefront
 * awning, a lens ring and soft panels, drawn in the same 1.75 stroke as the icon set, coloured
 * only with brand tokens. Decorative: always aria-hidden, the text next to them carries meaning.
 */
export type IllustrationKind = 'clear' | 'nomatch' | 'error' | 'notfound' | 'scanning' | 'empty';

const S = 'var(--kw-ink-3)';
const LINE = 'var(--kw-line-strong)';
const A = 'var(--kw-accent)';

function Store({ tint }: { tint: string }) {
  return (
    <g>
      <rect
        x="38"
        y="52"
        width="84"
        height="56"
        rx="0"
        fill="var(--kw-surface)"
        stroke={LINE}
        strokeWidth="2"
      />
      <path
        d="M32 52 38 34h84l6 18z"
        fill={tint}
        stroke={LINE}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M32 52a8.7 8.7 0 0 0 17.3 0 8.7 8.7 0 0 0 17.4 0 8.7 8.7 0 0 0 17.3 0 8.7 8.7 0 0 0 17.3 0 8.7 8.7 0 0 0 17.3 0"
        fill={tint}
        stroke={LINE}
        strokeWidth="2"
        transform="translate(-4 0) scale(1.05 1)"
      />
      <rect
        x="70"
        y="76"
        width="20"
        height="32"
        rx="0"
        fill="var(--kw-surface-3)"
        stroke={LINE}
        strokeWidth="2"
      />
      <rect
        x="46"
        y="72"
        width="16"
        height="14"
        rx="0"
        fill="var(--kw-surface-2)"
        stroke={LINE}
        strokeWidth="2"
      />
      <rect
        x="98"
        y="72"
        width="16"
        height="14"
        rx="0"
        fill="var(--kw-surface-2)"
        stroke={LINE}
        strokeWidth="2"
      />
    </g>
  );
}

const ART: Record<IllustrationKind, ReactNode> = {
  clear: (
    <>
      <Store tint="var(--kw-ok-bg)" />
      <circle cx="124" cy="40" r="17" fill="var(--kw-ok)" />
      <path
        d="m116 40 6 6 11-12"
        fill="none"
        stroke="#fff"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  empty: (
    <>
      <Store tint="var(--kw-accent-soft)" />
      <circle
        cx="124"
        cy="38"
        r="15"
        fill="none"
        stroke={A}
        strokeWidth="3"
        strokeDasharray="4 5"
      />
      <circle cx="124" cy="38" r="4" fill={A} />
    </>
  ),
  scanning: (
    <>
      <Store tint="var(--kw-accent-soft)" />
      <circle
        cx="124"
        cy="40"
        r="17"
        fill="var(--kw-surface)"
        stroke={A}
        strokeWidth="3"
        strokeDasharray="70 40"
      />
      <path d="M124 40l9-9" stroke={A} strokeWidth="3" strokeLinecap="round" />
      <circle cx="124" cy="40" r="3.5" fill={A} />
    </>
  ),
  nomatch: (
    <>
      <rect
        x="30"
        y="34"
        width="100"
        height="14"
        rx="0"
        fill="var(--kw-surface)"
        stroke={LINE}
        strokeWidth="2"
      />
      <rect
        x="30"
        y="56"
        width="100"
        height="14"
        rx="0"
        fill="var(--kw-surface)"
        stroke={LINE}
        strokeWidth="2"
      />
      <rect
        x="30"
        y="78"
        width="100"
        height="14"
        rx="0"
        fill="var(--kw-surface)"
        stroke={LINE}
        strokeWidth="2"
      />
      <circle
        cx="108"
        cy="70"
        r="22"
        fill="var(--kw-surface)"
        fillOpacity=".85"
        stroke={A}
        strokeWidth="3"
      />
      <path d="m124 86 14 14" stroke={A} strokeWidth="4" strokeLinecap="round" />
      <path d="M100 63l16 14M116 63l-16 14" stroke={S} strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  error: (
    <>
      <Store tint="var(--kw-crit-bg)" />
      <path
        d="M124 22l19 33h-38z"
        fill="var(--kw-crit)"
        stroke="var(--kw-surface)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M124 33v10M124 48h.01" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
    </>
  ),
  notfound: (
    <>
      <Store tint="var(--kw-warn-bg)" />
      <circle cx="124" cy="40" r="17" fill="var(--kw-warn)" />
      <path
        d="M118.5 36.5a5.5 5.5 0 1 1 8 4.9c-1.6.8-2.5 1.9-2.5 3.6M124 49.5h.01"
        fill="none"
        stroke="#fff"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </>
  ),
};

export function Illustration({ kind, size = 160 }: { kind: IllustrationKind; size?: number }) {
  return (
    <svg
      width={size}
      height={(size * 120) / 160}
      viewBox="0 0 160 120"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', maxInlineSize: '100%' }}
    >
      <ellipse cx="80" cy="112" rx="58" ry="5" fill="var(--kw-hover)" />
      {ART[kind]}
    </svg>
  );
}
