import type { Metadata } from 'next';
import Link from 'next/link';
import { hostConfigFromEnv } from '@/lib/auth';
import { PlanGrid } from './PlanGrid';
import styles from './marketing.module.css';

export const metadata: Metadata = {
  title: { absolute: 'Klyroo Watch: know when something breaks in your Shopify store' },
  description:
    'Monitor your Shopify storefront for broken pages, missing images, disappearing products, redirect changes and SEO changes. No app install, no store access.',
};

const CATCH = [
  ['Broken URLs', '/products/black-leggings now returns 404.'],
  ['Missing images', 'The second product image no longer loads.'],
  ['Unpublished or missing products', 'A product you pinned left your sitemap.'],
  ['Redirect problems', '/collections/sale now redirects to /collections/all.'],
  ['SEO changes', 'The page title changed from "Linen Shirt" to "Linen Shirt - SALE".'],
] as const;

const FAQ = [
  [
    'What do you access?',
    'Only public pages: your sitemap, product and collection pages and image URLs. We never ask for store access or admin credentials.',
  ],
  [
    'Do I need to install anything?',
    'No. There is no app to install. You add your domain and prove you own it with a DNS record or a meta tag.',
  ],
  [
    'Can you slow my store down?',
    'No. We crawl politely: at most 2 requests at a time with spacing between them, and we back off when your store asks us to.',
  ],
  [
    'What if my store is password protected?',
    'Use the DNS verification method. The meta tag may not show on the password page.',
  ],
] as const;

export default function MarketingHome() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <section className={styles.hero} aria-labelledby="hero-h">
        <h1 id="hero-h">Know when something breaks in your Shopify store.</h1>
        <p className={styles.lead}>
          Klyroo Watch checks your public storefront around the clock and alerts you within minutes
          when a product, page, image, redirect or title changes for the worse.
        </p>
        <form action={`${appUrl}/signup`} method="get" className={styles.domainForm}>
          <div style={{ display: 'grid', gap: 4 }}>
            <label htmlFor="home-domain" style={{ fontWeight: 600 }}>
              Your store domain
            </label>
            <input
              id="home-domain"
              name="domain"
              type="text"
              inputMode="url"
              autoComplete="url"
              placeholder="shop.example.com"
              style={{
                minBlockSize: 44,
                paddingInline: 12,
                borderRadius: 8,
                border: '1px solid var(--color-border-emphasized, #888)',
                font: 'inherit',
              }}
            />
          </div>
          <button
            type="submit"
            style={{
              minBlockSize: 44,
              paddingInline: 20,
              borderRadius: 8,
              border: 0,
              background: 'var(--color-accent, #2563eb)',
              color: 'var(--color-on-accent, #fff)',
              font: 'inherit',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Monitor My Store
          </button>
        </form>
      </section>

      <section className={styles.section} aria-labelledby="how-h">
        <h2 id="how-h">How it works</h2>
        <ol className={styles.grid}>
          {[
            ['1. Add your domain', 'Enter the domain customers visit.'],
            ["2. Prove it's yours", 'Add a DNS TXT record or a meta tag.'],
            ['3. Get alerts', 'We email you when something breaks, and again when it is fixed.'],
          ].map(([t, d]) => (
            <li key={t} className={styles.tile}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
        <p>No app install, no store access.</p>
      </section>

      <section className={styles.section} aria-labelledby="catch-h">
        <h2 id="catch-h">What we catch</h2>
        <ul className={styles.grid}>
          {CATCH.map(([t, d]) => (
            <li key={t} className={styles.tile}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="alert-h">
        <h2 id="alert-h">A sample alert</h2>
        <div className={styles.alert}>
          <p style={{ margin: 0, fontWeight: 700 }}>
            [Critical] /products/black-leggings returns 404 on example.com
          </p>
          <p>We checked this page 2 times and got 404 both times. It was fine at 09:30.</p>
          <p style={{ margin: 0 }}>
            Suggested action: check whether the product handle changed or the product was
            unpublished.
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="trust-h">
        <h2 id="trust-h">Public pages only</h2>
        <p className={styles.lead}>
          We read what any visitor can read, with a published user agent.{' '}
          <Link href="/bot">See how our crawler behaves</Link>.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="price-h">
        <h2 id="price-h">Pricing</h2>
        <PlanGrid />
      </section>

      <section className={`${styles.section} ${styles.faq}`} aria-labelledby="faq-h">
        <h2 id="faq-h">Questions</h2>
        {FAQ.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
