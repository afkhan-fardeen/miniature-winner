import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Reset your password' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className={styles.title} tabIndex={-1} data-page-title>
        Reset your password
      </h1>
      <ForgotForm />
      <div className={styles.alt}>
        <Link href="/login">Back to sign in</Link>
      </div>
    </>
  );
}
