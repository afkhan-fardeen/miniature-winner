import type { ReactNode } from 'react';
import Link from 'next/link';
import { Icon, type IconName } from './brand/Icon';
import { Illustration, type IllustrationKind } from './brand/Illustration';
import styles from './ui.module.css';

export function Card({
  title,
  children,
  as: Tag = 'section',
  headingLevel = 2,
  actions,
}: {
  title?: string;
  children: ReactNode;
  as?: 'section' | 'div';
  headingLevel?: 2 | 3;
  actions?: ReactNode;
}) {
  const H = `h${headingLevel}` as 'h2' | 'h3';
  return (
    <Tag className={styles.card}>
      {title ? (
        <div className={styles.cardHead}>
          <H className={styles.cardTitle}>{title}</H>
          {actions}
        </div>
      ) : null}
      {children}
    </Tag>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
}) {
  return (
    <header className={styles.pageHeader}>
      <div style={{ minInlineSize: 0 }}>
        {breadcrumbs?.length ? (
          <nav aria-label="Breadcrumb" className={styles.crumbs}>
            {breadcrumbs.map((b, i) => (
              <span key={b.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {b.href ? (
                  <Link href={b.href}>{b.label}</Link>
                ) : (
                  <span aria-current="page">{b.label}</span>
                )}
                {i < breadcrumbs.length - 1 ? (
                  <span className={styles.crumbSep}>
                    <Icon name="chevron" size={12} strokeWidth={2.25} />
                  </span>
                ) : null}
              </span>
            ))}
          </nav>
        ) : null}
        <h1 className={styles.pageTitle} tabIndex={-1} data-page-title>
          {title}
        </h1>
        {description ? <p className={styles.pageDesc}>{description}</p> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}

export type Tone = 'crit' | 'warn' | 'ok' | 'accent';

export function StatCard({
  label,
  value,
  hint,
  href,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  tone?: Tone;
  icon?: IconName;
}) {
  return (
    <div className={`${styles.card} ${styles.stat} ${tone ? styles[`tone_${tone}`] : ''}`}>
      <span className={styles.statLabel}>
        {icon ? <Icon name={icon} size={15} /> : null}
        {href ? <Link href={href}>{label}</Link> : label}
      </span>
      <span className={styles.statValue}>{value}</span>
      {hint ? <span className={styles.statHint}>{hint}</span> : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
  illustration = 'empty',
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  illustration?: IllustrationKind;
}) {
  return (
    <div className={styles.state}>
      <Illustration kind={illustration} />
      <h2 className={styles.stateTitle}>{title}</h2>
      {children ? <p className={styles.stateBody}>{children}</p> : null}
      {action}
    </div>
  );
}

/** Error card for error boundaries and failed loads. `role="alert"` announces it. */
export function ErrorState({
  title = "We couldn't load this page",
  children = 'Check your connection and try again.',
  action,
}: {
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.state} role="alert">
      <Illustration kind="error" />
      <h2 className={styles.stateTitle}>{title}</h2>
      <p className={styles.stateBody}>{children}</p>
      {action}
    </div>
  );
}

export function Skeleton({
  width = '100%',
  height = 16,
}: {
  width?: number | string;
  height?: number | string;
}) {
  return (
    <span
      className={styles.skeleton}
      style={{ inlineSize: width, blockSize: height }}
      aria-hidden
    />
  );
}

/** Loading placeholder with a polite status for assistive tech. */
export function LoadingBlock({ label = 'Loading', rows = 6 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className={styles.stack}>
      <span className={styles.srOnly}>{label}</span>
      <Skeleton width="40%" height={36} />
      <div className={styles.grid4}>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} height={96} />
        ))}
      </div>
      {Array.from({ length: Math.max(rows - 4, 2) }, (_, i) => (
        <Skeleton key={i} height={44} />
      ))}
    </div>
  );
}

export function StepList({
  steps,
  current,
}: {
  steps: string[];
  /** zero-based */
  current: number;
}) {
  return (
    <div className={styles.stepper}>
      <p className={styles.stepSummary} aria-hidden>
        Step {current + 1} of {steps.length}: {steps[current]}
      </p>
      <ol className={styles.steps} aria-label="Setup progress">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={i === current ? 'step' : undefined}
            className={`${styles.step} ${i === current ? styles.stepCurrent : ''} ${i < current ? styles.stepDone : ''}`}
          >
            <span className={styles.stepLabelMobile}>
              {s}
              {i < current ? <span className={styles.srOnly}> (done)</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Split `a` and `b` into common prefix / changed middle / common suffix for highlighting. */
function splitDiff(a: string, b: string) {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return {
    pre: a.slice(0, p),
    a: a.slice(p, a.length - s),
    b: b.slice(p, b.length - s),
    post: a.slice(a.length - s),
  };
}

export function DiffView({ before, after }: { before: string; after: string }) {
  const d = splitDiff(before, after);
  const side = (mid: string) => (
    <>
      {d.pre}
      {mid ? <mark className={styles.diffMark}>{mid}</mark> : null}
      {d.post}
    </>
  );
  return (
    <div className={styles.diff}>
      <div className={`${styles.diffBox} ${styles.diffBefore}`}>
        <span className={styles.diffHead}>
          <Icon name="close" size={13} strokeWidth={2.5} aria-hidden />
          Before
        </span>
        <p className={styles.diffBody}>{before ? side(d.a) : '(empty)'}</p>
      </div>
      <div className={`${styles.diffBox} ${styles.diffAfter}`}>
        <span className={styles.diffHead}>
          <Icon name="check" size={13} strokeWidth={2.5} aria-hidden />
          After
        </span>
        <p className={styles.diffBody}>{after ? side(d.b) : '(empty)'}</p>
      </div>
    </div>
  );
}

export function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.min(100, Math.round((value / Math.max(max, 1)) * 100));
  return (
    <div>
      <div className={styles.row} style={{ justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--kw-ink-2)' }}>
          {value.toLocaleString('en-GB')} of {max.toLocaleString('en-GB')}
        </span>
      </div>
      <div
        className={styles.meter}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div
          className={`${styles.meterFill} ${pct >= 90 ? styles.meterWarn : ''}`}
          style={{ inlineSize: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** Health score as a ring. Band text (not only colour) states the level. */
export function ScoreRing({
  score,
  size = 150,
  label,
}: {
  score: number;
  size?: number;
  /** Accessible sentence, e.g. "Health score 82 out of 100, down 6 since yesterday". */
  label?: string;
}) {
  const stroke = Math.round(size * 0.09);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const band =
    clamped >= 90
      ? { t: 'Healthy', c: 'var(--kw-ok)' }
      : clamped >= 70
        ? { t: 'Fair', c: 'var(--kw-warn)' }
        : { t: 'At risk', c: 'var(--kw-crit)' };
  return (
    <div
      className={styles.ring}
      style={{ inlineSize: size, blockSize: size }}
      role="img"
      aria-label={label ?? `Health score ${clamped} out of 100`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          className={styles.ringTrack}
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
        />
        <circle
          className={styles.ringArc}
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={band.c}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className={styles.ringNum} aria-hidden>
        <strong style={{ fontSize: size * 0.3 }}>{clamped}</strong>
        <span>{band.t}</span>
      </span>
    </div>
  );
}

/** Tiny trend line. Decorative unless `label` is given. */
export function Sparkline({
  values,
  width = 120,
  height = 36,
  label,
  tone = 'accent',
}: {
  values: number[];
  width?: number;
  height?: number;
  label?: string;
  tone?: 'accent' | 'ok' | 'crit';
}) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pad = 3;
  const x = (i: number) => pad + (i * (width - pad * 2)) / (values.length - 1);
  const y = (v: number) => height - pad - ((v - min) / Math.max(max - min, 1)) * (height - pad * 2);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const color =
    tone === 'ok' ? 'var(--kw-ok)' : tone === 'crit' ? 'var(--kw-crit)' : 'var(--kw-accent)';
  const last = values.length - 1;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'block', maxInlineSize: '100%' }}
    >
      <polygon
        points={`${pad},${height} ${pts.join(' ')} ${width - pad},${height}`}
        fill={color}
        opacity="0.12"
      />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={x(last)}
        cy={y(values[last]!)}
        r="3.2"
        fill={color}
        stroke="var(--kw-surface)"
        strokeWidth="2"
      />
    </svg>
  );
}

/** Stacked horizontal bar of issue counts by severity, with a legend that carries the numbers. */
export function SeverityBar({
  critical,
  warning,
  info,
}: {
  critical: number;
  warning: number;
  info: number;
}) {
  const total = critical + warning + info;
  const segs = [
    { k: 'Critical', n: critical, c: 'var(--kw-crit)', icon: 'critical' as const },
    { k: 'Warning', n: warning, c: 'var(--kw-warn)', icon: 'warning' as const },
    { k: 'Info', n: info, c: 'var(--kw-info)', icon: 'info' as const },
  ];
  return (
    <div>
      <div className={styles.sevBar} aria-hidden>
        {total === 0 ? (
          <span
            className={styles.sevSeg}
            style={{ flex: 1, background: 'var(--kw-ok)', opacity: 0.5 }}
          />
        ) : (
          segs.map((s) =>
            s.n > 0 ? (
              <span key={s.k} className={styles.sevSeg} style={{ flex: s.n, background: s.c }} />
            ) : null,
          )
        )}
      </div>
      <ul className={styles.legend} aria-label="Active issues by severity">
        {segs.map((s) => (
          <li key={s.k}>
            <span className={styles.swatch} style={{ background: s.c }} aria-hidden />
            {s.k} <strong>{s.n}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type TimelineEntry = {
  id: string;
  text: ReactNode;
  at: string | null;
  icon?: IconName;
  tone?: 'crit' | 'warn' | 'ok' | 'info';
};

export function Timeline({ items, now }: { items: TimelineEntry[]; now?: number }) {
  return (
    <ol className={styles.timeline}>
      {items.map((it) => (
        <li key={it.id} className={styles.tlItem}>
          <span className={`${styles.tlDot} ${it.tone ? styles[`tlDot_${it.tone}`] : ''}`}>
            <Icon name={it.icon ?? 'clock'} size={14} strokeWidth={2} />
          </span>
          <span className={styles.tlText}>{it.text}</span>
          <span className={styles.tlTime}>
            <Time iso={it.at} now={now} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function KeyValue({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className={styles.kv}>
      {items.map((e) => (
        <div key={e.label} style={{ display: 'contents' }}>
          <dt>{e.label}</dt>
          <dd>{e.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stack({ children, gap = 16 }: { children: ReactNode; gap?: number }) {
  return (
    <div className={styles.stack} style={{ gap }}>
      {children}
    </div>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid4}>{children}</div>;
}

export function Split({ children }: { children: ReactNode }) {
  return <div className={styles.split}>{children}</div>;
}

/** `<time>` with an absolute UTC tooltip. Relative text is computed against `now` (server render time). */
const currentTime = () => Date.now();

export function Time({ iso, now }: { iso: string | null; now?: number }) {
  const nowMs = now ?? currentTime();
  if (!iso) return <span>Never</span>;
  const t = new Date(iso).getTime();
  const diff = Math.round((nowMs - t) / 60000);
  const abs = new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  let text: string;
  const a = Math.abs(diff);
  const unit =
    a < 60 ? `${a} min` : a < 2880 ? `${Math.round(a / 60)} h` : `${Math.round(a / 1440)} d`;
  if (a < 1) text = 'just now';
  else text = diff >= 0 ? `${unit} ago` : `in ${unit}`;
  return (
    <time
      dateTime={new Date(t).toISOString()}
      title={abs}
      style={{ fontVariantNumeric: 'tabular-nums' }}
    >
      {text}
    </time>
  );
}

export function LinkButton({
  href,
  children,
  primary,
  size,
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
  size?: 'sm' | 'lg';
}) {
  return (
    <Link
      href={href}
      className={`${styles.btn} ${primary ? styles.btn_primary : styles.btn_secondary} ${size === 'lg' ? styles.btnLg : size === 'sm' ? styles.btnSm : ''}`}
    >
      {children}
    </Link>
  );
}

/** Small tone pill for states that are not issue severities (resource state, monitor state). */
export function Pill({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'ok' | 'warn' | 'crit' | 'info';
  children: ReactNode;
}) {
  const t =
    tone === 'ok'
      ? styles.st_resolved
      : tone === 'warn'
        ? styles.sev_warning
        : tone === 'crit'
          ? styles.sev_critical
          : tone === 'info'
            ? styles.sev_info
            : '';
  return <span className={`${styles.badge} ${styles.status} ${t}`}>{children}</span>;
}

/** Link-based tab bar for route-driven sections (settings). */
export function NavTabs({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label} className={styles.navTabs}>
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.current ? 'page' : undefined}
          className={`${styles.navTab} ${i.current ? styles.navTabOn : ''}`}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className={styles.toolbar}>{children}</div>;
}
