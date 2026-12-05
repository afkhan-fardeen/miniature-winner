import type { Metadata } from 'next';
import { hostConfigFromEnv } from '@/lib/auth';
import { ScanRunner } from '../ScanRunner';
import styles from '../scan.module.css';

export const metadata: Metadata = { title: 'Scan result', robots: { index: false, follow: false } };

export default async function ScanResultPage({ params }: { params: Promise<{ scanId: string }> }) {
  const { scanId } = await params;
  const { appUrl } = hostConfigFromEnv();
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Scan result</h1>
      <p className={styles.lede}>Results are kept for 24 hours, then deleted.</p>
      <ScanRunner initialDomain="" scanId={scanId} appUrl={appUrl} />
    </div>
  );
}
