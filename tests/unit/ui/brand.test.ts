import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PALETTE, TEXT_PAIRS, contrast } from '@/ui/brand/palette';
import { emailTokens } from '@/ui/brand/email-tokens';
import { Icon, Illustration, Logo, LogoMark } from '@/ui';

describe('brand tokens (A11Y-06)', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const p of TEXT_PAIRS) {
      it(`${theme}: ${p.name} reaches ${p.min}:1`, () => {
        expect(contrast(PALETTE[p.fg][theme], PALETTE[p.bg][theme])).toBeGreaterThanOrEqual(p.min);
      });
    }
  }

  it('white text on the accent fill passes AA in both themes', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(contrast('#ffffff', PALETTE.accentFill[t])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('email tokens mirror the palette', () => {
    expect(emailTokens.light.accent).toBe(PALETTE.accent.light);
    expect(emailTokens.dark.accent).toBe(PALETTE.accent.dark);
    expect(emailTokens.light.critical.fg).toBe(PALETTE.critFg.light);
  });
});

describe('brand components', () => {
  it('logo mark is decorative unless titled', () => {
    expect(renderToStaticMarkup(h(LogoMark, {}))).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(h(LogoMark, { title: 'Klyroo Watch' }))).toContain('role="img"');
  });
  it('wordmark names both parent and product', () => {
    const out = renderToStaticMarkup(h(Logo, {}));
    expect(out).toContain('Klyroo');
    expect(out).toContain('Watch');
  });
  it('icons use one stroke weight by default and are hidden from assistive tech', () => {
    for (const n of ['url', 'img', 'prs', 'rdr', 'seo', 'critical', 'warning', 'info'] as const) {
      const out = renderToStaticMarkup(h(Icon, { name: n }));
      expect(out).toContain('stroke-width="1.75"');
      expect(out).toContain('aria-hidden="true"');
    }
  });
  it('illustrations are decorative', () => {
    expect(renderToStaticMarkup(h(Illustration, { kind: 'error' }))).toContain(
      'aria-hidden="true"',
    );
  });
});
