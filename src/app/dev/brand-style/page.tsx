import { notFound } from 'next/navigation';
import {
  Button,
  Card,
  CHECK_KIND_ICON,
  Checkbox,
  EmptyState,
  Icon,
  Illustration,
  Input,
  KindTag,
  Logo,
  LogoMark,
  Meter,
  PageHeader,
  ScoreRing,
  Select,
  SeverityBadge,
  Sparkline,
  StatusPill,
  Switch,
  type IconName,
  type IllustrationKind,
} from '@/ui';
import { PALETTE, TEXT_PAIRS, contrast } from '@/ui/brand/palette';
import styles from './brand.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Brand style', robots: { index: false } };

const ICONS: IconName[] = [
  'url',
  'img',
  'prs',
  'rdr',
  'seo',
  'critical',
  'warning',
  'info',
  'resolved',
  'overview',
  'issues',
  'watchlist',
  'resources',
  'notifications',
  'settings',
  'billing',
  'help',
  'search',
  'check',
  'copy',
  'chevron',
  'chevronDown',
  'external',
  'plus',
  'menu',
  'close',
  'pin',
  'refresh',
  'clock',
  'mail',
  'shield',
  'user',
  'logout',
  'arrow',
];
const ILLUS: IllustrationKind[] = ['clear', 'empty', 'scanning', 'nomatch', 'error', 'notfound'];
const SCALE: [string, string, string][] = [
  ['Display', 'clamp(36px, 5.2vw, 60px) / 1.02, 300, -0.04em', 'var(--kw-font-display)'],
  ['Heading 1', '32px / 1.12, 300, -0.025em', 'var(--kw-font-display)'],
  ['Heading 2', '24px / 1.2, 300, -0.02em', 'var(--kw-font-display)'],
  ['Heading 3', '18px / 24px, 400', 'var(--kw-font-display)'],
  ['Body', '15px / 22px, 300 (app), 16px / 26px (marketing)', 'var(--kw-font-text)'],
  ['Small', '13px / 18px', 'var(--kw-font-text)'],
  ['Mono', '12.5px / 19px, system monospace', 'var(--kw-font-mono)'],
];
const SIZE: Record<string, number> = {
  Display: 48,
  'Heading 1': 32,
  'Heading 2': 24,
  'Heading 3': 18,
  Body: 15,
  Small: 13,
  Mono: 13,
};

export default function BrandStyle() {
  if (process.env.NODE_ENV === 'production' && process.env.KLYROO_DEV_GALLERY !== '1') notFound();
  const ratio = (fg: keyof typeof PALETTE, bg: keyof typeof PALETTE, t: 'light' | 'dark') =>
    contrast(PALETTE[fg][t], PALETTE[bg][t]);
  return (
    <main id="main" className={styles.page}>
      <PageHeader
        title="Klyroo Watch brand"
        description="Living style guide. The rules are written down in docs/brand.md; this page shows them rendered from the real tokens and components."
      />

      <section className={styles.sec} aria-labelledby="logo">
        <h2 id="logo">Logo</h2>
        <p className={styles.note}>
          The mark is a lens ring with a sweep hand: a radar sweep over a storefront, and a clock
          hand, in three strokes so it holds at 16 px. &quot;Klyroo&quot; is the parent brand and
          sits in the heaviest weight; &quot;Watch&quot; is the product, one weight lighter. Keep
          clear space equal to the height of the dot on all sides and never stretch, recolour or
          outline it.
        </p>
        <div
          className={styles.grid}
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}
        >
          <div className={styles.panel}>
            <Logo size={40} />
            <small>Primary, on light</small>
          </div>
          <div className={`${styles.panel} ${styles.panelDark}`}>
            <Logo size={40} />
            <small>Primary, on dark (tile uses the same accent)</small>
          </div>
          <div className={`${styles.panel} ${styles.panelAccent}`}>
            <Logo size={40} variant="glyph" />
            <small>Mono glyph on accent</small>
          </div>
          <div className={styles.panel}>
            <div className={styles.row}>
              <LogoMark size={64} />
              <LogoMark size={32} />
              <LogoMark size={16} />
              <LogoMark size={16} variant="glyph" />
            </div>
            <small>
              Mark at 64, 32 and 16 px; mono glyph at 16 px. Minimum 16 px (mark) and 96 px wide
              (lockup).
            </small>
          </div>
        </div>
        <p className={styles.note}>
          Parent relationship: in footers and the auth panel the lockup reads &quot;Klyroo
          Watch&quot; followed by the line &quot;A Klyroo product.&quot; Files: /icon.svg,
          /brand/logo-light.svg, /brand/logo-dark.svg, /brand/logo-mark-mono.svg,
          /brand/logo-mark-reverse.svg.
        </p>
      </section>

      <section className={styles.sec} aria-labelledby="colour">
        <h2 id="colour">Colour</h2>
        <p className={styles.note}>
          Warm bone neutrals and one ultramarine beacon accent. Semantic colours are reserved for
          severity and state, always with an icon and a text label. Both themes follow the operating
          system with no script, so there is no flash.
        </p>
        <div className={styles.grid}>
          {(Object.keys(PALETTE) as (keyof typeof PALETTE)[]).map((k) => (
            <div key={k} className={styles.swatch}>
              <div className={styles.chip} style={{ background: PALETTE[k].light }} />
              <div className={styles.chip} style={{ background: PALETTE[k].dark }} />
              <div className={styles.swatchMeta}>
                <strong>{k}</strong>
                <code>L {PALETTE[k].light}</code>
                <code>D {PALETTE[k].dark}</code>
              </div>
            </div>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className={styles.tbl}>
            <caption style={{ textAlign: 'start', padding: '8px 0', fontWeight: 500 }}>
              Contrast ratios (WCAG 2.2). Text needs 4.5:1, icons and bars 3:1.
            </caption>
            <thead>
              <tr>
                <th scope="col">Pair</th>
                <th scope="col">Light</th>
                <th scope="col">Dark</th>
                <th scope="col">Need</th>
              </tr>
            </thead>
            <tbody>
              {TEXT_PAIRS.map((p) => {
                const l = ratio(p.fg, p.bg, 'light');
                const d = ratio(p.fg, p.bg, 'dark');
                return (
                  <tr key={p.name}>
                    <th scope="row">{p.name}</th>
                    <td className={l >= p.min ? styles.pass : styles.fail}>{l.toFixed(2)}:1</td>
                    <td className={d >= p.min ? styles.pass : styles.fail}>{d.toFixed(2)}:1</td>
                    <td>{p.min}:1</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className={styles.sec} aria-labelledby="type">
        <h2 id="type">Typography</h2>
        <p className={styles.note}>
          One family: Inter (variable, optical size axis), self-hosted through next/font with a
          size-adjusted fallback, so nothing shifts when it loads. Body 300, UI labels 400, headings
          300 with tight tracking, 500 at most. Data uses tabular numerals.
        </p>
        {SCALE.map(([n, spec, fam]) => (
          <div key={n} className={styles.specimen}>
            <small>{n}</small>
            <div>
              <div
                style={{
                  fontFamily: fam,
                  fontSize: SIZE[n],
                  fontWeight:
                    n === 'Display' || n.startsWith('Heading 1') || n.startsWith('Heading 2')
                      ? 300
                      : n === 'Heading 3'
                        ? 400
                        : 300,
                  letterSpacing: n === 'Display' ? '-0.04em' : undefined,
                  lineHeight: 1.15,
                }}
              >
                Know when something breaks
              </div>
              <small>{spec}</small>
            </div>
          </div>
        ))}
      </section>

      <section className={styles.sec} aria-labelledby="tokens">
        <h2 id="tokens">Spacing, radius and elevation</h2>
        <div>
          {[4, 8, 12, 16, 24, 32, 48, 72].map((n, i) => (
            <div key={n} className={styles.space}>
              <code>--kw-s{i + 1}</code>
              <i style={{ inlineSize: n }} />
              {n}px
            </div>
          ))}
        </div>
        <div className={styles.row}>
          {(['sm', 'md', 'lg', 'xl'] as const).map((r) => (
            <div key={r} className={styles.box} style={{ ['--_r' as string]: `var(--kw-r-${r})` }}>
              r-{r}
            </div>
          ))}
        </div>
        <div className={styles.row}>
          {[1, 2, 3].map((e) => (
            <div
              key={e}
              className={styles.box}
              style={{
                ['--_r' as string]: 'var(--kw-r-md)',
                ['--_s' as string]: `var(--kw-shadow-${e})`,
              }}
            >
              shadow-{e}
            </div>
          ))}
          <div
            className={`${styles.box} ${styles.focusDemo}`}
            style={{ ['--_r' as string]: 'var(--kw-r-md)' }}
          >
            focus ring
          </div>
        </div>
        <p className={styles.note}>
          Motion: 120 to 260 ms, ease (0.2, 0.7, 0.2, 1), nothing that moves content out of place.
          All motion is removed under prefers-reduced-motion.
        </p>
      </section>

      <section className={styles.sec} aria-labelledby="sev">
        <h2 id="sev">Severity and status</h2>
        <div className={styles.row}>
          <SeverityBadge severity="critical" />
          <SeverityBadge severity="warning" />
          <SeverityBadge severity="info" />
          {(['new', 'open', 'acknowledged', 'resolved', 'ignored'] as const).map((s) => (
            <StatusPill key={s} status={s} />
          ))}
          <StatusPill status="open" reopened />
        </div>
        <div className={styles.row}>
          {Object.keys(CHECK_KIND_ICON).map((k) => (
            <KindTag key={k} kind={k} />
          ))}
        </div>
        <div className={styles.row}>
          <ScoreRing score={92} size={96} />
          <ScoreRing score={74} size={96} />
          <ScoreRing score={41} size={96} />
          <Sparkline values={[3, 5, 4, 8, 7, 9, 12]} width={140} height={44} />
        </div>
      </section>

      <section className={styles.sec} aria-labelledby="icons">
        <h2 id="icons">Iconography</h2>
        <p className={styles.note}>
          One set, drawn on a 24 px grid with a 1.75 px stroke, round caps and joins, no fills.
          Check kinds and severities have distinct silhouettes (octagon, triangle, circle) so
          meaning never relies on colour.
        </p>
        <div
          className={styles.grid}
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}
        >
          {ICONS.map((n) => (
            <div key={n} className={styles.iconCell}>
              <Icon name={n} size={24} />
              {n}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.sec} aria-labelledby="controls">
        <h2 id="controls">Buttons, inputs and states</h2>
        <div className={styles.row}>
          <Button label="Primary" />
          <Button label="Secondary" variant="secondary" />
          <Button label="Ghost" variant="ghost" />
          <Button label="Destructive" variant="destructive" />
          <Button label="Disabled" isDisabled />
          <Button label="Loading" isLoading />
          <Button label="Small" size="sm" variant="secondary" />
          <Button label="Large" size="lg" />
        </div>
        <div
          className={styles.grid}
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}
        >
          <Input
            label="Default"
            name="a"
            placeholder="shop.example.com"
            hint="Hint text sits under the label."
          />
          <Input
            label="Error"
            name="b"
            defaultValue="not an email"
            error="Enter an email like name@example.com."
          />
          <Select
            label="Select"
            name="c"
            options={[
              { value: '1', label: 'All kinds' },
              { value: '2', label: 'URL' },
            ]}
          />
          <div style={{ display: 'grid', gap: 4 }}>
            <Checkbox label="Checkbox" defaultChecked />
            <Switch label="Switch" description="Email me about Critical issues" defaultChecked />
          </div>
        </div>
        <div style={{ maxInlineSize: 420 }}>
          <Meter label="Monitored URLs" value={460} max={500} />
        </div>
      </section>

      <section className={styles.sec} aria-labelledby="illus">
        <h2 id="illus">Illustrations</h2>
        <p className={styles.note}>
          Spot drawings for empty, error and not-found states. Decorative, so always paired with a
          heading and a next step.
        </p>
        <div className={styles.grid}>
          {ILLUS.map((k) => (
            <div key={k} className={styles.panel}>
              <Illustration kind={k} />
              <small>{k}</small>
            </div>
          ))}
        </div>
        <EmptyState title="No open issues" illustration="clear">
          Last checked 4 minutes ago.
        </EmptyState>
        <Card title="Card">Cards use surface, a 1 px line and elevation 1.</Card>
      </section>

      <section className={styles.sec} aria-labelledby="voice">
        <h2 id="voice">Voice and tone</h2>
        <p className={styles.note}>
          Plain, calm, specific. We tell people what changed, where and what to check. No hype, no
          exclamation marks, no emoji, no blame.
        </p>
        <div className={styles.dosdonts}>
          <div className={styles.do}>
            <h3>Say</h3>
            <ul>
              <li>[Critical] /products/black-leggings returns 404 on example.com</li>
              <li>No open issues. Last checked 4 minutes ago.</li>
              <li>We couldn&apos;t save your settings. Check your connection and try again.</li>
              <li>Klyroo only reads public pages. We never ask for store access.</li>
            </ul>
          </div>
          <div className={styles.dont}>
            <h3>Avoid</h3>
            <ul>
              <li>Uh-oh! Something went wrong!</li>
              <li>Supercharge your store with AI-powered monitoring</li>
              <li>You forgot to verify your domain</li>
              <li>Trusted by thousands of merchants (no claims we cannot show)</li>
            </ul>
          </div>
        </div>
      </section>
    </main>
  );
}
