import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNext } from '@/lib/auth';
import { SignupForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Create your account' };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const domain = sp.domain?.slice(0, 253);
  return (
    <>
      <h1 className={styles.title} tabIndex={-1} data-page-title>
        Create your account
      </h1>
      <SignupForm next={safeNext(sp.next)} domain={domain} />
      <div className={styles.alt}>
        <Link href="/login">I already have an account</Link>
      </div>
    </>
  );
}
