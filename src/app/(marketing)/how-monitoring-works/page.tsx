import type { Metadata } from 'next';
import Link from 'next/link';
import { brand } from '@/config/brand';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon } from '@/ui';
import { CATCH, FinalCta, PageHero, SectionHead } from '../_components/Sections';
import styles from '../marketing.module.css';
import x from '../_components/extra.module.css';

const DESC =
  'How Klyroo Sentinel monitors a Shopify storefront: what it checks, how often, how it confirms a problem before alerting you, and how it stays polite to your store.';

export const metadata: Metadata = {
  title: 'How monitoring works',
  description: DESC,
  alternates: { canonical: '/how-monitoring-works' },
  openGraph: {
    title: `How monitoring works | ${brand.productName}`,
    description: DESC,
    url: '/how-monitoring-works',
  },
};

const SCHEDULE = [
  ['Watchlist and top URLs', 'Every 15 minutes'],
  ['Sitemap changes', 'Every 15 to 60 minutes'],
  ['Full URL sweep', 'Daily'],
  ['Images', 'Every 6 hours'],
  ['Redirects', 'Every 6 hours'],
  ['SEO fields (title, description, canonical, robots)', 'Daily'],
] as const;

export default function MethodologyPage() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <div className={styles.wrap}>
        <PageHero kicker="Methodology" title="How monitoring works.">
          What we look at, how often, and how we decide something is worth an email.
        </PageHero>
        <div className={styles.prose} style={{ maxInlineSize: 760 }}>
          <h2>Where we look</h2>
          <p>
            {brand.productName} reads the public side of your store: your sitemap, product and
            collection pages, and the image URLs on them. It does not log in, call the Shopify admin
            API or need an app install. Recurring checks only run for domains whose owner has proven
            ownership with a DNS TXT record or a meta tag.
          </p>
          <h2>What we check</h2>
        </div>
        <ul className={x.grid3}>
          {CATCH.map((c) => (
            <li key={c.code} className={x.tile}>
              <span className={x.tileIcon}>
                <Icon name={c.icon} size={20} strokeWidth={2} />
              </span>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
            </li>
          ))}
        </ul>
      </div>

      <section className={styles.section} aria-labelledby="sched-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Schedule" id="sched-h" title="Default check frequency.">
            Pinned products are checked most often, because they are the pages that must stay live.
          </SectionHead>
          <ul className={x.timeline}>
            {SCHEDULE.map(([k, v]) => (
              <li key={k}>
                <b>{v}</b>
                <span>{k}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="sev-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Severity" id="sev-h" title="Confirm first, then rank." />
          <div className={styles.prose} style={{ maxInlineSize: 760 }}>
            <p>
              A failed check is retried, and an issue is created only when a second attempt after a
              short delay confirms it. That keeps one-off network blips out of your inbox.
            </p>
            <table className={styles.specTable}>
              <tbody>
                <tr>
                  <th scope="row">Critical</th>
                  <td>
                    A watchlist product fails, returns an error or disappears from the sitemap.
                  </td>
                </tr>
                <tr>
                  <th scope="row">Warning</th>
                  <td>
                    An unexpected redirect destination, an SEO title change or a missing secondary
                    image.
                  </td>
                </tr>
                <tr>
                  <th scope="row">Info</th>
                  <td>Smaller metadata updates worth knowing about.</td>
                </tr>
              </tbody>
            </table>
            <p>
              Severity always comes with an icon and a word, never colour alone. When the problem
              clears, we send a recovery email that says how long it lasted.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="polite-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Politeness" id="polite-h" title="Built not to be a burden." />
          <div className={styles.prose} style={{ maxInlineSize: 760 }}>
            <p>
              At most 2 concurrent requests per store, at least 250 ms between them, no cookies and
              no credentials. We slow down on 429 responses and honour Retry-After. Every request
              identifies itself as <code>{brand.userAgent}</code>. Details, allowlisting and opt-out
              are on the <Link href="/bot">crawler page</Link>.
            </p>
            <p>
              What we do not do: run JavaScript-heavy browsing, submit forms, add to cart or test
              checkout. Sentinel watches pages, not transactions.
            </p>
          </div>
        </div>
      </section>
      <FinalCta appUrl={appUrl} />
    </>
  );
}
