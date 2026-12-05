import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { Icon } from '@/ui';
import styles from '../marketing.module.css';
import x from '../_components/extra.module.css';

export const metadata: Metadata = {
  title: `${brand.botName} crawler`,
  description: `How the ${brand.productName} crawler behaves, how to allowlist it and how to opt out.`,
  alternates: { canonical: '/bot' },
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
            <tr>
              <th scope="row">Free scan</th>
              <td>A capped sample of at most 50 public URLs, rate limited</td>
            </tr>
          </tbody>
        </table>
        <h2 id="allowlist">How to allowlist us</h2>
        <p>
          If your store sits behind a firewall, bot protection or a CDN rule, allow requests whose
          user agent contains <code>{brand.botName}</code>. Match on the user agent token, not on IP
          addresses: our crawler runs on shared cloud infrastructure and addresses change.
        </p>
        <pre
          className={x.codeBlock}
        >{`User-agent contains: ${brand.botName}\nAction: allow, skip bot challenge`}</pre>
        <p>
          In Shopify, bot rules are managed by Shopify itself, so there is usually nothing to do. If
          you use an extra firewall such as Cloudflare, add a rule that skips challenges for the
          user agent above.
        </p>
        <h2 id="opt-out">How to opt out</h2>
        <p>
          Opting out is simple: you decide whether we monitor your store. Remove the domain from
          your Klyroo account and checks stop immediately.
        </p>
        <p>
          If you are not a customer and want requests to your domain to stop, email{' '}
          <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> from an address on the
          domain and we block it the same day.
        </p>
        <h2>Contact</h2>
        <p>
          If our crawler causes a problem, email{' '}
          <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> with your domain and we
          will respond quickly.
        </p>
        <div className={styles.callout}>
          <Icon name="info" size={18} />
          <span>Sentinel never logs in, fills forms or visits checkout.</span>
        </div>
      </div>
    </div>
  );
}
