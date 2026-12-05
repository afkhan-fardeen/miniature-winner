import { brand } from '@/config/brand';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { Icon, Logo, SeverityBadge, ThemeScript, ThemeToggle } from '@/ui';
import styles from './auth.module.css';

// Nonce CSP requires per-request rendering (05-security.md).
export const dynamic = 'force-dynamic';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <div className={styles.split}>
      <ThemeScript nonce={nonce} />
      <aside className={styles.panel} aria-label={`About ${brand.productName}`}>
        <Link href="/login" className={styles.panelBrand} aria-label={brand.productName}>
          <Logo size={32} showParent />
        </Link>
        <div>
          <h2 className={styles.panelTitle}>Find out first, before your customers do.</h2>
          <p className={styles.panelLead}>
            {brand.productName} checks your public storefront and emails you when a product, page,
            image, redirect or title changes for the worse.
          </p>
        </div>
        <ul className={styles.miniFeed} aria-label="Example alerts">
          <li style={{ ['--i' as string]: 0 }}>
            <SeverityBadge severity="critical" /> Product returns 404 <code>/products/...</code>
          </li>
          <li style={{ ['--i' as string]: 1 }}>
            <SeverityBadge severity="warning" /> Redirect changed <code>/collections/sale</code>
          </li>
          <li style={{ ['--i' as string]: 2 }}>
            <SeverityBadge severity="info" /> Meta description updated
          </li>
        </ul>
        <p className={styles.reassure}>
          <Icon name="shield" size={18} />
          Sentinel only reads public pages. We never ask for store access.
        </p>
      </aside>
      <main id="main" className={styles.formCol}>
        <div className={styles.card}>
          <Link href="/login" className={styles.mobileBrand} aria-label={brand.productName}>
            <Logo size={28} />
          </Link>
          {children}
          <p className={styles.fine}>
            <Icon name="shield" size={16} />
            Sentinel only reads public pages. We never ask for store access.
          </p>
          <div className={styles.themeRow}>
            <ThemeToggle />
          </div>
        </div>
      </main>
    </div>
  );
}
