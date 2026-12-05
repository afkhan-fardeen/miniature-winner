import { brand, hostOfUrl } from '@/config/brand';
import { Icon, KindTag, ScoreRing, SeverityBadge, Sparkline, type Severity } from '@/ui';
import styles from './marketing.module.css';

/**
 * Illustrative product preview built from the real UI parts. The data is invented for the picture
 * and the figure says so; nothing here is a customer, a store or a metric.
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

export function ProductPreview() {
  return (
    <figure className={styles.preview} style={{ margin: 0 }}>
      <div className={styles.previewBar} aria-hidden>
        <span className={styles.previewDots}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.previewUrl}>
          {hostOfUrl(brand.appUrl)} / example-store.com / overview
        </span>
      </div>
      <div className={styles.previewBody}>
        <div className={styles.previewTop}>
          <ScoreRing score={86} size={96} label="Example health score: 86 out of 100" />
          <div>
            <p className={styles.previewLabel}>Storefront health</p>
            <p className={styles.previewBig}>1 critical issue needs attention</p>
          </div>
          <div className={styles.previewSpark}>
            <p className={styles.previewLabel}>Checks, last 7 days</p>
            <Sparkline
              values={[880, 905, 900, 931, 927, 944, 952]}
              width={170}
              height={40}
              label="Example sparkline of daily check counts, steady"
            />
          </div>
        </div>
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
      <div className={styles.floatCard} aria-hidden>
        <Icon name="mail" size={18} />
        Critical alert emailed once a second check confirms it
      </div>
    </figure>
  );
}
