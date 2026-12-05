import { brand } from '@/config/brand';
import type { Metadata } from 'next';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon } from '@/ui';
import { PlanGrid } from '../PlanGrid';
import styles from '../marketing.module.css';

export const metadata: Metadata = {
  title: 'Pricing',
  openGraph: {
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
  description: 'Starter, Growth and Scale plans. Priced by monitored URLs, not products.',
};

export default function PricingPage() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <div className={styles.wrap}>
      <header className={styles.pageHero}>
        <p className={styles.kicker}>Pricing</p>
        <h1>Pricing</h1>
        <p className={styles.lead}>
          Plans are sized by monitored URLs, not products. Change or cancel any time.
        </p>
      </header>
      <PlanGrid href={`${appUrl}/signup`} />
      <p className={styles.fineprint}>
        Prices in US dollars. A monitored URL is any product, collection or page we check on a
        schedule.
      </p>
      <div className={styles.callout} style={{ marginBlock: 32 }}>
        <Icon name="shield" size={18} />
        <span>Sentinel only reads public pages. We never ask for store access.</span>
      </div>
    </div>
  );
}
