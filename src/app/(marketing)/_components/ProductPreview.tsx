import { brand, hostOfUrl } from '@/config/brand';
import { Icon, KindTag, SeverityBadge, type Severity } from '@/ui';
import styles from '../marketing.module.css';
import x from './extra.module.css';

/**
 * Illustrative product preview drawn in CSS and SVG. The data is invented for the picture and the
 * figure says so; nothing here is a customer, a store or a metric.
 */
const FEED: { sev: Severity; kind: string; title: string; path: string; when: string }[] = [
  {
    sev: 'critical',
    kind: 'PRS',
    title: 'Watchlist product returns 404',
    path: '/products/black-leggings',
    when: '3 min ago',
  },
  {
    sev: 'warning',
    kind: 'RDR',
    title: 'Redirect destination changed',
    path: '/collections/sale',
    when: '9 min ago',
  },
  {
    sev: 'warning',
    kind: 'SEO',
    title: 'Page title changed',
    path: '/products/linen-shirt',
    when: '12 min ago',
  },
  {
    sev: 'info',
    kind: 'IMG',
    title: 'Image is slow to load',
    path: '/products/sample-product-9',
    when: '24 min ago',
  },
];

const KINDS = [
  ['URL', '0', false],
  ['IMG', '1', false],
  ['PRS', '1', true],
  ['RDR', '1', false],
  ['SEO', '1', false],
] as const;

function Ring({ score }: { score: number }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className={x.ringWrap} role="img" aria-label={`Example health score: ${score} out of 100`}>
      <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden>
        <circle cx="46" cy="46" r={r} fill="none" stroke="var(--kw-surface-3)" strokeWidth="8" />
        <circle
          cx="46"
          cy="46"
          r={r}
          fill="none"
          stroke="var(--kw-warn)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(c * score) / 100} ${c}`}
          transform="rotate(-90 46 46)"
        />
      </svg>
      <span className={x.ringNum} aria-hidden>
        {score}
        <small>Fair</small>
      </span>
    </div>
  );
}

function Spark() {
  const v = [880, 905, 900, 931, 927, 944, 952];
  const min = 860;
  const max = 960;
  const pts = v.map((n, i) => [(i / 6) * 190, 40 - ((n - min) / (max - min)) * 34] as const);
  const line = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  return (
    <svg
      className={x.sparkSvg}
      viewBox="0 0 190 44"
      preserveAspectRatio="none"
      role="img"
      aria-label="Example sparkline of daily check counts, steady"
    >
      <polygon points={`0,44 ${line} 190,44`} fill="currentColor" opacity="0.07" />
      <polyline
        points={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function ProductPreview() {
  return (
    <figure className={styles.preview} style={{ margin: 0 }}>
      <div className={styles.previewBar} aria-hidden>
        <span className={styles.previewDots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.previewUrl}>{hostOfUrl(brand.appUrl)} / overview</span>
      </div>
      <div className={styles.previewBody}>
        <div className={styles.previewTop}>
          <Ring score={86} />
          <div>
            <p className={styles.previewLabel}>Storefront health</p>
            <p className={styles.previewBig}>1 critical issue needs attention</p>
            <div className={x.chips} aria-label="Open issues by severity">
              <span className={`${x.sev} ${x.sevCrit}`}>
                <Icon name="critical" size={13} strokeWidth={2.25} /> 1 Critical
              </span>
              <span className={`${x.sev} ${x.sevWarn}`}>
                <Icon name="warning" size={13} strokeWidth={2.25} /> 2 Warning
              </span>
              <span className={`${x.sev} ${x.sevInfo}`}>
                <Icon name="info" size={13} strokeWidth={2.25} /> 1 Info
              </span>
            </div>
          </div>
          <div className={styles.previewSpark}>
            <p className={styles.previewLabel}>Checks, last 7 days</p>
            <Spark />
          </div>
        </div>
        <ul className={x.kinds} aria-label="Example open issues by check">
          {KINDS.map(([k, n, bad]) => (
            <li key={k} className={bad ? x.bad : undefined}>
              <b>{k}</b>
              {n} open
            </li>
          ))}
        </ul>
        <ul className={styles.feed} aria-label="Example issue feed">
          {FEED.map((f, i) => (
            <li key={f.path + f.kind} className={styles.feedItem} style={{ ['--i' as string]: i }}>
              <SeverityBadge severity={f.sev} />
              <span className={styles.feedMain}>
                <span className={styles.feedTitle}>
                  <KindTag kind={f.kind} /> {f.title}
                </span>
                <span className={styles.feedPath}>{f.path}</span>
              </span>
              <span className={styles.feedTime}>{f.when}</span>
            </li>
          ))}
        </ul>
        <figcaption className={styles.previewNote}>Example data, for illustration</figcaption>
      </div>
    </figure>
  );
}
