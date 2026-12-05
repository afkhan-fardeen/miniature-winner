import type { Metadata } from 'next';
import { hostConfigFromEnv } from '@/lib/auth';
import { PageHero } from '../_components/Sections';
import styles from '../marketing.module.css';
import { ScanRunner } from './ScanRunner';
import scan from './scan.module.css';

export const metadata: Metadata = {
  title: 'Free store scan',
  description:
    'Scan up to 50 public pages of your Shopify store for broken links, missing images and SEO gaps. No account needed.',
  alternates: { canonical: '/scan' },
};

/** Unverified one-off scan flow. `/scan?domain=<d>` starts the scan straight away and carries the domain to sign-up. */
export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const { appUrl } = hostConfigFromEnv();
  return (
    <div className={styles.wrap}>
      <PageHero kicker="Free scan" title="Scan your store, no account needed.">
        A capped sample of up to 50 public pages, checked for broken URLs, missing images, redirect
        problems and missing titles. Nothing is stored beyond 24 hours.
      </PageHero>
      <div className={scan.flowWrap}>
        <ScanRunner initialDomain={(sp.domain ?? '').trim().slice(0, 253)} appUrl={appUrl} />
      </div>
    </div>
  );
}
