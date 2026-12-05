import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon, LogoMark } from '@/ui';
import { DomainForm } from './_components/DomainForm';
import { JsonLd } from './_components/JsonLd';
import { ProductPreview } from './_components/ProductPreview';
import {
  AlertMock,
  CatchSection,
  Faq,
  FinalCta,
  HowItWorks,
  PlanGrid,
  SectionHead,
  TrustRow,
} from './_components/Sections';
import Link from 'next/link';
import styles from './marketing.module.css';
import x from './_components/extra.module.css';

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
      <section className={styles.heroSection} aria-labelledby="hero-h">
        <div className={`${styles.wrap} ${styles.heroGrid}`}>
          <div>
            <p className={styles.eyebrow}>
              <LogoMark variant="glyph" size={16} />
              Storefront monitoring for Shopify
            </p>
            <h1 id="hero-h" className={`${styles.heroH1} ${x.heroBig}`}>
              Know when something breaks in your <em>Shopify store.</em>
            </h1>
            <p className={styles.lead}>
              {brand.productName} checks your public storefront around the clock and emails you
              within minutes when a product, page, image, redirect or title changes for the worse.
            </p>
            <DomainForm />
            <ul className={styles.assure}>
              {['No app install', 'No store access', 'Public pages only'].map((t) => (
                <li key={t}>
                  <Icon name="check" size={16} strokeWidth={2.5} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <ProductPreview />
        </div>
      </section>

      <TrustRow />
      <CatchSection />
      <HowItWorks />
      <AlertMock />

      <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="price-h">
        <div className={styles.wrap}>
          <SectionHead
            kicker="Pricing"
            id="price-h"
            title="Priced by monitored URLs, not products."
          />
          <PlanGrid href={`${appUrl}/signup`} />
          <p className={styles.fineprint}>
            Prices in US dollars. <Link href="/pricing">Compare plans</Link>.
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="faq-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Questions" id="faq-h" title="Before you add your store." />
          <Faq items={FAQ} />
        </div>
      </section>

      <FinalCta appUrl={appUrl} />
    </>
  );
}
