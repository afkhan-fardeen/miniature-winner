import type { ReactNode } from 'react';
import styles from './auth.module.css';

// Nonce CSP requires per-request rendering (05-security.md).
export const dynamic = 'force-dynamic';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className={styles.wrap}>
      <div className={styles.card}>
        <p className={styles.brand}>Klyroo Watch</p>
        {children}
        <p className={styles.fine}>
          Klyroo only reads public pages. We never ask for store access.
        </p>
      </div>
    </main>
  );
}
