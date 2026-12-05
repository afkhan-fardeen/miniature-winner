import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNext } from '@/lib/auth';
import { isFixtureMode, isSupabaseConfigured } from '@/lib/auth/mode';
import { LoginForm } from '../forms';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next, '/onboarding');
  const notice =
    sp.error === 'callback'
      ? 'That sign-in link is invalid or has expired. Request a new one.'
      : !isFixtureMode() && !isSupabaseConfigured()
        ? 'Sign-in is not configured in this environment.'
        : undefined;
  return (
    <>
      <div>
        <h1 className={styles.title} tabIndex={-1} data-page-title>
          Welcome back
        </h1>
        <p className={styles.sub}>Sign in to see what changed on your storefront.</p>
      </div>
      <LoginForm next={next} notice={notice} />
      <div className={styles.alt}>
        <span>New here?</span>
        <Link href={`/signup${next !== '/onboarding' ? `?next=${encodeURIComponent(next)}` : ''}`}>
          Create an account
        </Link>
      </div>
    </>
  );
}
