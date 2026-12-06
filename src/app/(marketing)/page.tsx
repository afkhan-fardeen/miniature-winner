import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { hostConfigFromEnv } from '@/lib/auth';
import { DomainForm } from './_components/DomainForm';
import { JsonLd } from './_components/JsonLd';
import { Faq, PlanGrid } from './_components/Sections';
import Link from 'next/link';
import styles from './marketing.module.css';
import h from './home.module.css';

const TITLE = `${brand.productName}: know when something breaks in your Shopify store`;
const DESC =
  'Monitor your Shopify storefront for broken pages, missing images, disappearing products, redirect changes and SEO changes. No app install, no store access.';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESC,
  alternates: { canonical: '/' },
  openGraph: {
    title: TITLE,
    description: DESC,
    url: '/',
    images: [
      {
        url: '/og/home.png',
        width: 1200,
        height: 630,
        alt: `${brand.productName}: find out first, before your customers do`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESC,
    images: ['/og/home.png'],
  },
};

const CHECKS = [
  ['Broken pages', 'Pages that return errors or time out.'],
  ['Missing images', 'Product images that stop loading.'],
  ['Missing products', 'Products that drop out of your sitemap or fail.'],
  ['Redirect problems', 'Redirects that change, chain or loop.'],
  ['SEO changes', 'Title, description and canonical changes.'],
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
  [
    'How do you decide what counts as a problem?',
    'Every issue has a severity. Critical covers pinned products that fail or disappear. Warning covers unexpected redirects and title changes. Info covers smaller metadata updates.',
  ],
] as const;

export default function MarketingHome() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: brand.productName,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          description: DESC,
          url: brand.marketingUrl,
          publisher: { '@type': 'Organization', name: brand.companyName, url: brand.parentUrl },
          offers: ['Starter:19', 'Growth:39', 'Scale:79'].map((o) => ({
            '@type': 'Offer',
            name: o.split(':')[0],
            price: o.split(':')[1],
            priceCurrency: 'USD',
          })),
        }}
      />
      <section className={`${styles.wrap} ${h.hero}`} aria-labelledby="hero-h">
        <h1 id="hero-h" className={h.h1}>
          Know when your Shopify store breaks.
        </h1>
        <p className={h.lead}>
          We check your public storefront all day and email you when a page, product, image or
          redirect goes wrong.
        </p>
        <div className={h.form}>
          <DomainForm />
          <p className={h.note}>No app to install. No store access. Public pages only.</p>
        </div>
      </section>

      <section className={`${styles.wrap} ${h.block}`} aria-labelledby="check-h">
        <div className={h.narrow}>
          <h2 id="check-h" className={h.h2}>
            What we check
          </h2>
          <ul className={h.list}>
            {CHECKS.map(([t, d]) => (
              <li key={t}>
                <b>{t}</b>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${styles.wrap} ${h.block}`} aria-labelledby="how-h">
        <div className={h.narrow}>
          <h2 id="how-h" className={h.h2}>
            Set up in five minutes
          </h2>
          <ol className={h.steps}>
            <li>
              <b>1. Add your domain</b>
              Enter the address customers visit.
            </li>
            <li>
              <b>2. Prove it&rsquo;s yours</b>
              Add a DNS record or a meta tag.
            </li>
            <li>
              <b>3. Get alerts</b>
              We email you when something breaks, and again when it&rsquo;s fixed.
            </li>
          </ol>
        </div>
      </section>

      <section className={`${styles.wrap} ${h.block}`} aria-labelledby="price-h">
        <h2 id="price-h" className={h.h2}>
          Simple pricing
        </h2>
        <PlanGrid href={`${appUrl}/signup`} />
        <p className={styles.fineprint}>
          Prices in US dollars. <Link href="/pricing">Compare plans</Link>.
        </p>
      </section>

      <section className={`${styles.wrap} ${h.block}`} aria-labelledby="faq-h">
        <div className={h.narrow}>
          <h2 id="faq-h" className={h.h2}>
            Questions
          </h2>
          <Faq items={FAQ} />
        </div>
      </section>
    </>
  );
}
