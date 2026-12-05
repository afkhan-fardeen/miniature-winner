import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { brandConfig } from '@/config/brand';
import { PALETTE, TEXT_PAIRS, contrast } from '@/ui/brand/palette';
import { emailLogo, emailTokens } from '@/ui/brand/email-tokens';
import {
  BadgeAccent,
  EndorsedLogo,
  Icon,
  Illustration,
  Logo,
  LogoMark,
  LogoStacked,
  ParentWordmark,
  Wordmark,
} from '@/ui';

describe('brand tokens (A11Y-06)', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const p of TEXT_PAIRS) {
      it(`${theme}: ${p.name} reaches ${p.min}:1`, () => {
        expect(contrast(PALETTE[p.fg][theme], PALETTE[p.bg][theme])).toBeGreaterThanOrEqual(p.min);
      });
    }
  }

  it('primary button label passes AA in both themes', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(contrast(PALETTE.onPrimary[t], PALETTE.primary[t])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the brand accent never doubles as a severity colour', () => {
    // Different hue families: the Critical mark must not be a near neighbour of the accent in either theme.
    const rgb = (hex: string) => {
      const n = Number.parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
    };
    const hue = (hex: string) => {
      const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      if (d === 0) return 0;
      const hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (hh * 60 + 360) % 360;
    };
    const dist = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    for (const t of ['light', 'dark'] as const) {
      expect(dist(hue(PALETTE.brand[t]), hue(PALETTE.crit[t]))).toBeGreaterThanOrEqual(10);
      expect(PALETTE.crit[t]).not.toBe(PALETTE.brand[t]);
      expect(PALETTE.critFg[t]).not.toBe(PALETTE.brandInk[t]);
    }
  });

  it('email tokens mirror the palette', () => {
    expect(emailTokens.light.accent).toBe(PALETTE.brand.light);
    expect(emailTokens.light.ink).toBe(PALETTE.ink.light);
    expect(emailTokens.light.bg).toBe(PALETTE.bg.light);
    expect(emailTokens.dark.ink).toBe(PALETTE.ink.dark);
    expect(emailTokens.light.critical.fg).toBe(PALETTE.critFg.light);
    expect(emailTokens.dark.critical.bg).toBe(PALETTE.critBg.dark);
    expect(contrast(emailTokens.light.onPrimary, emailTokens.light.primary)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('email logo PNG exists at 2x and matches the declared size', () => {
    const png = readFileSync('public/brand/email/logo-horizontal.png');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(emailLogo.width * 2);
    expect(png.readUInt32BE(20)).toBe(emailLogo.height * 2);
  });
});

describe('brand config', () => {
  it('derives the bot URL and user agent from the marketing host', () => {
    const c = brandConfig({ NEXT_PUBLIC_MARKETING_URL: 'https://example.test/' });
    expect(c.marketingUrl).toBe('https://example.test');
    expect(c.botUrl).toBe('https://example.test/bot');
    expect(c.userAgent).toBe('KlyrooSentinel/1.0 (+https://example.test/bot)');
    expect(c.productName).toBe('Klyroo Sentinel');
  });
  it('has production defaults when env is unset', () => {
    const c = brandConfig({});
    expect(c.marketingUrl).toMatch(/^https:\/\//);
    expect(c.appUrl).toMatch(/^https:\/\//);
    expect(c.parentUrl).toMatch(/^https:\/\//);
  });
});

describe('brand components', () => {
  it('logo mark is decorative unless titled', () => {
    expect(renderToStaticMarkup(h(LogoMark, {}))).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(h(LogoMark, { title: 'Klyroo Sentinel' }))).toContain('role="img"');
  });
  it('every lockup renders for every variant', () => {
    for (const C of [Logo, LogoMark, LogoStacked, Wordmark, ParentWordmark, EndorsedLogo]) {
      for (const variant of ['auto', 'light', 'dark', 'mono', 'monoInk', 'monoWhite'] as const) {
        const out = renderToStaticMarkup(h(C, { variant, title: 'Klyroo Sentinel' }));
        expect(out).toContain('<svg');
        expect(out).toContain('aria-label="Klyroo Sentinel"');
      }
    }
  });
  it('mono variant is one colour', () => {
    const out = renderToStaticMarkup(h(Logo, { variant: 'mono' }));
    expect(out).not.toContain('#FF3616');
    expect(out).toContain('currentColor');
  });
  it('icons use one stroke weight by default and are hidden from assistive tech', () => {
    for (const n of ['url', 'img', 'prs', 'rdr', 'seo', 'critical', 'warning', 'info'] as const) {
      const out = renderToStaticMarkup(h(Icon, { name: n }));
      expect(out).toContain('stroke-width="1.75"');
      expect(out).toContain('aria-hidden="true"');
    }
  });
  it('badge-accent renders its label', () => {
    expect(renderToStaticMarkup(h(BadgeAccent, null, 'New'))).toContain('New');
  });
  it('illustrations are decorative', () => {
    expect(renderToStaticMarkup(h(Illustration, { kind: 'error' }))).toContain(
      'aria-hidden="true"',
    );
  });
});
