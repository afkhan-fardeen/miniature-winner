import type { ReactNode } from 'react';
import { hostConfigFromEnv } from '@/lib/auth';
import { ThemeScript } from '@/ui';
import { SiteFooter, SiteHeader } from './_components/SiteChrome';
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
      <SiteHeader appUrl={appUrl} />
      <main id="main" className={styles.main}>
        {children}
      </main>
      <SiteFooter appUrl={appUrl} />
    </div>
  );
}
