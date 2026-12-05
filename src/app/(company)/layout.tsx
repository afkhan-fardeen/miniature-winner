import type { ReactNode } from 'react';
import { ThemeScript } from '@/ui';
import { CompanyFooter, CompanyHeader } from './_components/CompanyChrome';
import styles from './company.module.css';

/** Static shell for the company landing page (apex host, or /_company on preview hosts). */
export default function CompanyLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <ThemeScript />
      <a href="#main" className="kw-skip">
        Skip to content
      </a>
      <CompanyHeader />
      <main id="main">{children}</main>
      <CompanyFooter />
    </div>
  );
}
