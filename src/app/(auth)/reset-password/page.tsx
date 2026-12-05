import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth/session';
import { ResetForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Choose a new password', robots: { index: false } };

export default async function ResetPasswordPage() {
  await requireSession('/reset-password');
  return (
    <>
      <h1 className={styles.title} tabIndex={-1} data-page-title>
        Choose a new password
      </h1>
      <ResetForm />
    </>
  );
}
