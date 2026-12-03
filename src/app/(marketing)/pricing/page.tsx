import type { Metadata } from 'next';
import { hostConfigFromEnv } from '@/lib/auth';
import { PlanGrid } from '../PlanGrid';
import styles from '../marketing.module.css';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Starter, Growth and Scale plans. Priced by monitored URLs, not products.',
};

export default function PricingPage() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <section className={styles.section}>
      <h1 style={{ fontSize: 36, margin: '0 0 8px' }}>Pricing</h1>
      <p className={styles.lead}>
        Plans are sized by monitored URLs, not products. Change or cancel any time.
      </p>
      <PlanGrid />
      <p>
        <a href={`${appUrl}/signup`}>Create an account</a> to start.
      </p>
    </section>
  );
}
