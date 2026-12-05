import { brand } from '@/config/brand';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { hostConfigFromEnv } from '@/lib/auth';
import { Logo, LogoMark, ThemeScript, ThemeToggle } from '@/ui';
import styles from './marketing.module.css';

/** Static marketing shell for the marketing host (src/config/brand.ts). No cookies or headers, so pages prerender. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  const { appUrl } = hostConfigFromEnv();
  return (
    <div className={styles.page}>
      <ThemeScript />
      <a href="#main" className="kw-skip">
        Skip to content
      </a>
      <div className={styles.headerBar}>
        <header className={`${styles.header} ${styles.wrap}`}>
          <Link href="/" className={styles.brand} aria-label={`${brand.productName} home`}>
            <span className={styles.logoFull}>
              <Logo size={30} />
            </span>
            <span className={styles.logoSym}>
              <LogoMark size={30} />
            </span>
          </Link>
          <nav aria-label="Main" className={styles.nav}>
            <Link href="/pricing" className={styles.navHide}>
              Pricing
            </Link>
            <Link href="/docs/verify-domain" className={styles.navHide}>
              Docs
            </Link>
            <span className={styles.navHide}>
              <ThemeToggle compact />
            </span>
            <a href={`${appUrl}/login`}>Log in</a>
            <a href={`${appUrl}/signup`} className={styles.cta}>
              Monitor my store
            </a>
          </nav>
        </header>
      </div>
      <main id="main" className={styles.main}>
        {children}
      </main>
      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <div className={styles.footGrid}>
            <div className={styles.footBrand}>
              <Logo size={28} />
              <p>
                Storefront monitoring for Shopify. Reads public pages only, never asks for store
                access.
              </p>
            </div>
            <nav aria-label="Product" className={styles.footCol}>
              <h2>Product</h2>
              <ul>
                <li>
                  <Link href="/pricing">Pricing</Link>
                </li>
                <li>
                  <Link href="/docs/verify-domain">Verify your domain</Link>
                </li>
                <li>
                  <Link href="/bot">Our crawler</Link>
                </li>
              </ul>
            </nav>
            <nav aria-label="Legal" className={styles.footCol}>
              <h2>Legal</h2>
              <ul>
                <li>
                  <Link href="/legal/privacy">Privacy</Link>
                </li>
                <li>
                  <Link href="/legal/terms">Terms</Link>
                </li>
              </ul>
            </nav>
            <nav aria-label="Company" className={styles.footCol}>
              <h2>Contact</h2>
              <ul>
                <li>
                  <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
                </li>
                <li>
                  <a href={`${appUrl}/login`}>Log in</a>
                </li>
              </ul>
            </nav>
          </div>
          <div className={styles.footTheme}>
            <ThemeToggle />
          </div>
          <p className={styles.legalLine}>
            <span>
              {brand.productName} is a <a href={brand.parentUrl}>{brand.companyName}</a> product.
            </span>
            <span>
              Shopify is a trademark of Shopify Inc. Klyroo is not affiliated with Shopify.
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}
