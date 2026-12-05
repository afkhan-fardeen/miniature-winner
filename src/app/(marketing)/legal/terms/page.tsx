import { brand } from '@/config/brand';
import type { Metadata } from 'next';
import styles from '../../marketing.module.css';

export const metadata: Metadata = {
  title: 'Terms of service',
  alternates: { canonical: '/legal/terms' },
};

export default function Page() {
  return (
    <div className={styles.wrap}>
      <header className={styles.pageHero}>
        <p className={styles.kicker}>Legal</p>
        <h1>Terms of service</h1>
      </header>
      <div className={styles.prose}>
        <span className={styles.draft}>Draft</span>
        <p>
          This page is a placeholder. The final text is being prepared and will be published before
          general availability.
        </p>
        <p>
          Questions in the meantime:{' '}
          <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>.
        </p>
      </div>
    </div>
  );
}
