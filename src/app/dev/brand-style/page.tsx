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
  BadgeAccent,
  Chip,
  EndorsedLogo,
  Logo,
  LogoMark,
  LogoStacked,
  ParentWordmark,
  Wordmark,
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
import { brand } from '@/config/brand';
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
  ['Headline display', '64 / 77, 400, -0.56px, system sans', 'var(--kw-font-display)'],
  ['Headline lg', '47 / 68, 400, -0.64px, system sans', 'var(--kw-font-display)'],
  ['Headline md', '34 / 41, 400, -0.16px, Geist', 'var(--kw-font-text)'],
  ['Headline sm', '25 / 30, 400, Geist', 'var(--kw-font-text)'],
  ['Body lg', '18 / 28, 400, system sans (lead copy)', 'var(--kw-font-system)'],
  ['Body md', '16 / 24, 400, system sans', 'var(--kw-font-system)'],
  ['Body sm', '14 / 20, 400, Geist (interface text)', 'var(--kw-font-text)'],
  ['Label lg', '14 / 20, 500, Geist (buttons, navigation)', 'var(--kw-font-text)'],
  ['Label md', '12 / 16, 500, Geist (chips, tabs)', 'var(--kw-font-text)'],
  ['Label sm', '11 / 14, 500, Geist Mono (counts, identifiers)', 'var(--kw-font-mono)'],
  ['Code md', '13 / 18, 400, Geist Mono', 'var(--kw-font-mono)'],
];
const SIZE: Record<string, number> = {
  'Headline display': 52,
  'Headline lg': 42,
  'Headline md': 34,
  'Headline sm': 25,
  'Body lg': 18,
  'Body md': 16,
  'Body sm': 14,
  'Label lg': 14,
  'Label md': 12,
  'Label sm': 11,
  'Code md': 13,
};

export default function BrandStyle() {
  if (process.env.NODE_ENV === 'production' && process.env.KLYROO_DEV_GALLERY !== '1') notFound();
  const ratio = (fg: keyof typeof PALETTE, bg: keyof typeof PALETTE, t: 'light' | 'dark') =>
    contrast(PALETTE[fg][t], PALETTE[bg][t]);
  return (
    <main id="main" className={styles.page}>
      <PageHeader
        title={`${brand.productName} brand`}
        description="Living style guide. The rules are written down in docs/brand.md; this page shows them rendered from the real tokens and components."
      />

      <section className={styles.sec} aria-labelledby="logo">
        <h2 id="logo">Logo</h2>
        <p className={styles.note}>
          The symbol is the lookout: a tile (the shop window, the shield) with an almond aperture
          cut out and a pupil inside. Three shapes, so it holds at 16 px and in one colour. The
          pupil carries the brand accent. The wordmark is hand-built monoline letters, with
          &quot;Klyroo&quot; one weight heavier than &quot;Sentinel&quot;. Geometry is shared by the
          React components, the exported files and the share images (src/ui/brand/logo-art.ts).
        </p>
        <div
          className={styles.grid}
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}
        >
          <div className={styles.panel}>
            <Logo size={40} variant="light" />
            <small>Horizontal lockup, on light (primary)</small>
          </div>
          <div className={`${styles.panel} ${styles.panelDark}`}>
            <Logo size={40} variant="dark" />
            <small>Horizontal lockup, on dark</small>
          </div>
          <div className={styles.panel}>
            <LogoStacked size={48} variant="light" />
            <small>Stacked lockup</small>
          </div>
          <div className={styles.panel}>
            <Wordmark size={24} variant="light" />
            <ParentWordmark size={24} variant="light" />
            <small>Wordmark and parent wordmark (Klyroo)</small>
          </div>
          <div className={styles.panel}>
            <EndorsedLogo size={44} variant="light" />
            <small>Endorsement lockup: a Klyroo product</small>
          </div>
          <div className={`${styles.panel} ${styles.panelInk}`}>
            <Logo size={40} variant="monoWhite" />
            <small>One colour, white, on ink</small>
          </div>
          <div className={`${styles.panel} ${styles.panelAccent}`}>
            <Logo size={40} variant="monoInk" />
            <small>One colour, ink, on the accent</small>
          </div>
          <div className={styles.panel}>
            <div className={styles.row}>
              <LogoMark size={64} variant="light" />
              <LogoMark size={32} variant="light" />
              <LogoMark size={16} variant="light" />
              <LogoMark size={16} variant="monoInk" />
            </div>
            <small>Symbol at 64, 32 and 16 px; one-colour symbol at 16 px.</small>
          </div>
        </div>
        <div className={styles.dosdonts}>
          <div className={styles.do}>
            <h3>Clear space and size</h3>
            <ul>
              <li>
                Clear space on every side equals the pupil diameter, 0.28 of the symbol height.
              </li>
              <li>
                Minimum size: symbol 16 px, horizontal lockup 24 px high (about 190 px wide),
                stacked 48 px high, endorsement 40 px high.
              </li>
              <li>
                Use the light file on light surfaces, the dark file on dark, the one-colour file on
                photos and accents.
              </li>
              <li>Under 32 px use the symbol alone.</li>
            </ul>
          </div>
          <div className={styles.dont}>
            <h3>Never</h3>
            <ul>
              <li>Stretch, rotate, outline or add shadows and gradients</li>
              <li>Recolour the pupil, or use the accent as the tile colour</li>
              <li>Retype the name in another font, or change the weights</li>
              <li>Place the logo on busy images or on a colour below 3:1 contrast</li>
              <li>Write the name as Klyroo Watch, KlyrooSentinel or Sentinel alone in a lockup</li>
            </ul>
          </div>
        </div>
        <p className={styles.note}>
          Files in /brand/svg and /brand/png (symbol at 16 to 1024 px, lockups at 256 to 2048 px
          wide), /icon.svg, /favicon.ico, /apple-touch-icon.png, /icon-maskable-512.png,
          /brand/email/logo-horizontal.png and /og/*.png. Regenerate everything with pnpm
          brand:build.
        </p>
      </section>

      <section className={styles.sec} aria-labelledby="colour">
        <h2 id="colour">Colour</h2>
        <p className={styles.note}>
          Hoplite: ink on white surfaces over a #EAEAEA canvas. Ink is the primary action colour.
          The orange-red accent #FF3616 is for brand moments only (logo pupil, badge-accent,
          highlights) and is never an error signal: it reaches 3.6:1 on white, so it is used for
          marks and fills, with ink text on it (4.8:1). Critical is a crimson with an octagon icon
          and a label. Semantic colours always ship with an icon and a text label. Light is the
          default; System and Dark are opt-in.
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
          System sans for display and long copy, Geist for interface text, Geist Mono for code and
          identifiers (Geist and Geist Mono are self-hosted through next/font). Headlines are light
          (400) and tightly tracked; labels are 500. Sentence case. Data uses tabular numerals.
        </p>
        {SCALE.map(([n, spec, fam]) => (
          <div key={n} className={styles.specimen}>
            <small>{n}</small>
            <div>
              <div
                style={{
                  fontFamily: fam,
                  fontSize: SIZE[n],
                  fontWeight: n.startsWith('Label') ? 500 : 400,
                  letterSpacing: n.startsWith('Headline') ? '-0.02em' : undefined,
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
        <p className={styles.note}>
          Accent versus Critical: the accent chip and badge below are brand moments. Critical is
          crimson, carries an octagon and the word Critical, and is the only red that means
          something is wrong.
        </p>
        <div className={styles.row}>
          <Chip>Filter: open</Chip>
          <BadgeAccent>New</BadgeAccent>
          <SeverityBadge severity="critical" />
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
          exclamation marks, no emoji, no blame. Naming: always &quot;Klyroo Sentinel&quot; on first
          mention and in titles, &quot;Sentinel&quot; afterwards. &quot;Klyroo&quot; alone means the
          company. The crawler is {brand.botName}.
        </p>
        <div className={styles.dosdonts}>
          <div className={styles.do}>
            <h3>Say</h3>
            <ul>
              <li>[Critical] /products/black-leggings returns 404 on example.com</li>
              <li>No open issues. Last checked 4 minutes ago.</li>
              <li>We couldn&apos;t save your settings. Check your connection and try again.</li>
              <li>Sentinel only reads public pages. We never ask for store access.</li>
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
