import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon } from '@/ui';
import { JsonLd } from '../_components/JsonLd';
import { Faq, FinalCta, PageHero, PlanGrid, PlanTable, SectionHead } from '../_components/Sections';
import styles from '../marketing.module.css';

const DESC =
  'Starter, Growth and Scale plans for Klyroo Sentinel, priced by monitored URLs, not products. Billed monthly in US dollars through Polar.';

export const metadata: Metadata = {
  title: 'Pricing',
  description: DESC,
  alternates: { canonical: '/pricing' },
  openGraph: {
    title: `Pricing | ${brand.productName}`,
    description: DESC,
    url: '/pricing',
    images: [
      {
        url: '/og/pricing.png',
        width: 1200,
        height: 630,
        alt: `${brand.productName} pricing: Starter, Growth and Scale`,
      },
    ],
  },
  twitter: { card: 'summary_large_image', images: ['/og/pricing.png'] },
};

const BILLING_FAQ = [
  [
    'What is a monitored URL?',
    'Any product, collection or page we check on a schedule. Images are checked as part of their product page and do not count separately.',
  ],
  [
    'Who handles billing?',
    'Polar is our billing provider and Merchant of Record. Polar takes your payment, issues the invoice and handles sales tax. Klyroo never sees your card details.',
  ],
  [
    'Can I change plan or cancel?',
    'Yes, any time from Settings, then Billing. Cancelling keeps your plan until the end of the period you paid for. Payment details and invoices are in the Polar customer portal.',
  ],
  [
    'What happens if I go over my limits?',
    'We tell you before it happens and say how to upgrade. Plan access only changes after Polar confirms a payment, never from a redirect or a browser request.',
  ],
  [
    'What if a payment fails?',
    'We email the account owner and give a grace period before monitoring is restricted. Your history is kept.',
  ],
  [
    'Which currency and taxes?',
    'Prices are in US dollars. As Merchant of Record, Polar adds any sales tax or VAT at checkout where it applies.',
  ],
] as const;

export default function PricingPage() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: BILLING_FAQ.map(([q, a]) => ({
            '@type': 'Question',
            name: q,
            acceptedAnswer: { '@type': 'Answer', text: a },
          })),
        }}
      />
      <div className={styles.wrap}>
        <PageHero kicker="Pricing" title="Plans sized by monitored URLs.">
          Not by products, seats or alerts. Change or cancel any time.
        </PageHero>
        <PlanGrid href={`${appUrl}/signup`} />
        <p className={styles.fineprint}>
          Prices in US dollars. Sentinel only reads public pages and never asks for store access.
        </p>
      </div>
      <section className={styles.section} aria-labelledby="compare-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Compare" id="compare-h" title="What each plan includes." />
          <PlanTable />
        </div>
      </section>
      <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="bill-h">
        <div className={styles.wrap}>
          <SectionHead kicker="Billing" id="bill-h" title="Billing questions." />
          <Faq items={BILLING_FAQ} />
          <div className={styles.callout} style={{ marginBlock: 32 }}>
            <Icon name="mail" size={18} />
            <span>
              Something else? Email{' '}
              <a href={`mailto:${brand.supportEmail}`} style={{ textDecoration: 'underline' }}>
                {brand.supportEmail}
              </a>
              .
            </span>
          </div>
        </div>
      </section>
      <FinalCta appUrl={appUrl} />
    </>
  );
}
