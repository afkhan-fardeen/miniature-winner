import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/ui';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'This link did not work', robots: { index: false } };

const STATES = {
  expired: {
    title: 'This link has expired',
    body: 'Email links work once and only for a short time. Request a new one and use the newest email.',
  },
  invalid: {
    title: "This link didn't work",
    body: 'It may have been used already, or opened in a different browser. Request a new link to continue.',
  },
} as const;

/** Landing page for failed email links (confirm, magic link, reset). Success redirects straight into the app. */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { status } = await searchParams;
  const c = status === 'expired' ? STATES.expired : STATES.invalid;
  return (
    <>
      <span className={styles.statusIcon} data-tone="bad" aria-hidden>
        <Icon name="critical" size={24} />
      </span>
      <div>
        <h1 className={styles.title} tabIndex={-1} data-page-title>
          {c.title}
        </h1>
        <p className={styles.sub}>{c.body}</p>
      </div>
      <div className={styles.actions}>
        <Link href="/login" className="kw-btn kw-btn-primary">
          Request a new sign-in link
        </Link>
        <Link href="/forgot-password" className="kw-btn kw-btn-secondary">
          Reset my password
        </Link>
      </div>
    </>
  );
}
