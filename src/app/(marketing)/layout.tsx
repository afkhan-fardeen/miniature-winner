import type { ReactNode } from 'react';
import Link from 'next/link';
import { hostConfigFromEnv } from '@/lib/auth';
import styles from './marketing.module.css';

/** Static marketing shell for watch.useklyroo.com. No cookies or headers, so pages prerender. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          Klyroo Watch
        </Link>
        <nav aria-label="Main">
          <Link href="/pricing">Pricing</Link>
          <Link href="/docs/verify-domain">Docs</Link>
          <a href={`${appUrl}/login`}>Log in</a>
          <a href={`${appUrl}/signup`}>Monitor my store</a>
        </nav>
      </header>
      <main id="main" className={styles.main}>
        {children}
      </main>
      <footer className={styles.footer}>
        <span>Klyroo Watch</span>
        <nav aria-label="Footer">
          <Link href="/pricing">Pricing</Link>
          <Link href="/bot">Our crawler</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
          <a href="mailto:support@useklyroo.com">Contact</a>
        </nav>
      </footer>
    </>
  );
}
