import type { Metadata } from 'next';
import styles from '../marketing.module.css';

export const metadata: Metadata = {
  title: 'KlyrooWatch crawler',
  description: 'How the Klyroo Watch crawler behaves and how to contact us.',
};

export default function BotPage() {
  return (
    <section className={styles.prose}>
      <h1>The KlyrooWatch crawler</h1>
      <p>
        Klyroo Watch checks public storefront pages for merchants who have proven they own the
        store. Our requests identify themselves with this user agent:
      </p>
      <p>
        <code>KlyrooWatch/1.0 (+https://watch.useklyroo.com/bot)</code>
      </p>
      <h2>How we behave</h2>
      <ul>
        <li>At most 2 concurrent requests per site, with at least 250 ms between requests.</li>
        <li>We honour 429 responses and Retry-After headers and slow down.</li>
        <li>We send no cookies and no credentials, and we only read public pages.</li>
        <li>Recurring checks only run for domains whose owner verified them.</li>
      </ul>
      <h2>Contact</h2>
      <p>
        If our crawler causes a problem, email{' '}
        <a href="mailto:support@useklyroo.com">support@useklyroo.com</a> with your domain and we
        will respond quickly.
      </p>
    </section>
  );
}
