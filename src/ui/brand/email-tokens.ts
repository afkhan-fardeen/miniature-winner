/**
 * Brand tokens for transactional email. Email clients ignore CSS variables and light-dark(), so
 * these are plain hex values (light first, dark alternates for clients that honour
 * prefers-color-scheme). Import from '@/ui/brand/email-tokens' in src/emails; do not duplicate.
 * Keep in sync with the tokens in src/app/globals.css (docs/brand.md lists the pairs).
 */
export const emailTokens = {
  font: {
    display: "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif",
    text: "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif",
    mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
  },
  light: {
    bg: '#fafaf8',
    surface: '#ffffff',
    line: '#e8e8e3',
    ink: '#0f0f12',
    ink2: '#3a3a42',
    accent: '#3a36d6',
    onAccent: '#ffffff',
    critical: { solid: '#d92d20', fg: '#b42318', bg: '#fdecea' },
    warning: { solid: '#c47400', fg: '#8a5000', bg: '#fff3d9' },
    info: { solid: '#1b84c4', fg: '#0a5a8a', bg: '#e3f1fa' },
    success: { solid: '#2a9d57', fg: '#17673a', bg: '#e3f5ea' },
  },
  dark: {
    bg: '#0e0f12',
    surface: '#17181c',
    line: '#2a2b32',
    ink: '#f2f1ee',
    ink2: '#b4b4bc',
    accent: '#8f8dff',
    onAccent: '#0f0f12',
    critical: { solid: '#ff6b5e', fg: '#ffa79e', bg: '#3a1714' },
    warning: { solid: '#f2b13e', fg: '#f6cb7a', bg: '#342509' },
    info: { solid: '#54b0ea', fg: '#92cff4', bg: '#0f2a3a' },
    success: { solid: '#4ccf84', fg: '#86dba9', bg: '#10301d' },
  },
  radius: { sm: 6, md: 10, lg: 14 },
  width: 600,
} as const;

/** Inline SVG-free logo for email: a data-URI-free, image-less lockup using text and a table cell tile. */
export const emailLogo = {
  /** Public PNG, generated from the same mark (see src/app/apple-icon.tsx). Use absolute URL in email. */
  pngPath: '/apple-icon',
  alt: 'Klyroo Watch',
  wordmark: { parent: 'Klyroo', product: 'Watch' },
} as const;
