import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNext } from '@/lib/auth';
import { isFixtureMode, isSupabaseConfigured } from '@/lib/auth/mode';
import { LoginForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const notice =
    sp.error === 'callback'
      ? 'That sign-in link is invalid or has expired. Request a new one.'
      : !isFixtureMode() && !isSupabaseConfigured()
        ? 'Sign-in is not configured in this environment.'
        : undefined;
  return (
    <>
      <h1 className={styles.title} tabIndex={-1} data-page-title>
        Sign in
      </h1>
      <LoginForm next={next} notice={notice} />
      <div className={styles.alt}>
        <Link href={`/signup${next !== '/sites' ? `?next=${encodeURIComponent(next)}` : ''}`}>
          Create an account
        </Link>
        <Link href="/forgot-password">Forgot password</Link>
      </div>
    </>
  );
}
