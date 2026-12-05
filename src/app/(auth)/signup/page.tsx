import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNext } from '@/lib/auth';
import { SignupForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Create your account', robots: { index: false } };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const domain = sp.domain?.slice(0, 253);
  return (
    <>
      <div>
        <h1 className={styles.title} tabIndex={-1} data-page-title>
          Create your account
        </h1>
        <p className={styles.sub}>
          Add your store next, prove it is yours and get your first scan.
        </p>
      </div>
      <SignupForm next={safeNext(sp.next, '/onboarding')} domain={domain} />
      <div className={styles.alt}>
        <span>Already have an account?</span>
        <Link href="/login">Sign in</Link>
      </div>
    </>
  );
}
