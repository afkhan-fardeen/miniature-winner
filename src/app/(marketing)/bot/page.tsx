import { brand } from '@/config/brand';
import type { Metadata } from 'next';
import { Icon } from '@/ui';
import styles from '../marketing.module.css';

export const metadata: Metadata = {
  title: `${brand.botName} crawler`,
  description: `How the ${brand.productName} crawler behaves and how to contact us.`,
};

export default function BotPage() {
  return (
    <div className={styles.wrap}>
      <header className={styles.pageHero}>
        <p className={styles.kicker}>Crawler</p>
        <h1>The {brand.botName} crawler</h1>
        <p className={styles.lead}>
          {brand.productName} checks public storefront pages for merchants who have proven they own
          the store. Our requests identify themselves with this user agent:
        </p>
      </header>
      <div className={styles.prose}>
        <p>
          <code>{brand.userAgent}</code>
        </p>
        <h2>How we behave</h2>
        <table className={styles.specTable}>
          <tbody>
            <tr>
              <th scope="row">Concurrency</th>
              <td>At most 2 concurrent requests per site</td>
            </tr>
            <tr>
              <th scope="row">Spacing</th>
              <td>At least 250 ms between requests</td>
            </tr>
            <tr>
              <th scope="row">Rate limits</th>
              <td>We honour 429 responses and Retry-After headers and slow down</td>
            </tr>
            <tr>
              <th scope="row">Data</th>
              <td>No cookies, no credentials, public pages only</td>
            </tr>
            <tr>
              <th scope="row">Who is checked</th>
              <td>Recurring checks only run for domains whose owner verified them</td>
            </tr>
          </tbody>
        </table>
        <h2>Contact</h2>
        <p>
          If our crawler causes a problem, email{' '}
          <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> with your domain and we
          will respond quickly.
        </p>
        <div className={styles.callout}>
          <Icon name="info" size={18} />
          <span>
            To stop all requests to your domain, tell us and we will pause it the same day.
          </span>
        </div>
      </div>
    </div>
  );
}
