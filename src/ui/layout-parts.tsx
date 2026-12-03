import type { ReactNode } from 'react';
import Link from 'next/link';
import styles from './ui.module.css';

export function Card({
  title,
  children,
  as: Tag = 'section',
  headingLevel = 2,
}: {
  title?: string;
  children: ReactNode;
  as?: 'section' | 'div';
  headingLevel?: 2 | 3;
}) {
  const H = `h${headingLevel}` as 'h2' | 'h3';
  return (
    <Tag className={styles.card}>
      {title ? <H className={styles.cardTitle}>{title}</H> : null}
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
      <div>
        {breadcrumbs?.length ? (
          <nav aria-label="Breadcrumb" className={styles.crumbs}>
            {breadcrumbs.map((b, i) => (
              <span key={b.label}>
                {b.href ? <Link href={b.href}>{b.label}</Link> : b.label}
                {i < breadcrumbs.length - 1 ? ' /' : ''}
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

export function StatCard({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
}) {
  return (
    <div className={`${styles.card} ${styles.stat}`}>
      <span className={styles.statLabel}>{href ? <Link href={href}>{label}</Link> : label}</span>
      <span className={styles.statValue}>{value}</span>
      {hint ? <span className={styles.statHint}>{hint}</span> : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.state}>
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
      <Skeleton width="40%" height={32} />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={40} />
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
    <ol className={styles.steps} aria-label="Setup progress">
      {steps.map((s, i) => (
        <li
          key={s}
          aria-current={i === current ? 'step' : undefined}
          className={`${styles.step} ${i === current ? styles.stepCurrent : ''} ${i < current ? styles.stepDone : ''}`}
        >
          {s}
          {i < current ? <span className={styles.srOnly}> (done)</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function DiffView({ before, after }: { before: string; after: string }) {
  return (
    <div className={styles.diff}>
      <div className={`${styles.diffBox} ${styles.diffBefore}`}>
        <span className={styles.diffLabel}>Before</span>
        {before || '(empty)'}
      </div>
      <div className={`${styles.diffBox} ${styles.diffAfter}`}>
        <span className={styles.diffLabel}>After</span>
        {after || '(empty)'}
      </div>
    </div>
  );
}

export function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.min(100, Math.round((value / Math.max(max, 1)) * 100));
  return (
    <div>
      <div className={styles.row} style={{ justifyContent: 'space-between' }}>
        <span>{label}</span>
        <span>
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
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <Link href={href} className={`${styles.linkButton} ${primary ? styles.linkButtonPrimary : ''}`}>
      {children}
    </Link>
  );
}
