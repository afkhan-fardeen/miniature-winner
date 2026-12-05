import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/ui';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Check your email', robots: { index: false } };

const COPY = {
  magic: {
    title: 'Check your email',
    body: 'If that address can sign in, a sign-in link is on its way. Open it on this device to continue.',
  },
  confirm: {
    title: 'Confirm your email',
    body: 'We sent a confirmation link to the address you entered. Open it to finish creating your account, then sign in.',
  },
  reset: {
    title: 'Check your email',
    body: 'If an account exists for that address, a link to choose a new password is on its way.',
  },
} as const;

export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { kind } = await searchParams;
  const c = COPY[(kind as keyof typeof COPY) in COPY ? (kind as keyof typeof COPY) : 'magic'];
  return (
    <>
      <span className={styles.statusIcon} aria-hidden>
        <Icon name="mail" size={24} />
      </span>
      <div>
        <h1 className={styles.title} tabIndex={-1} data-page-title>
          {c.title}
        </h1>
        <p className={styles.sub}>{c.body}</p>
      </div>
      <ul className={styles.steps}>
        <li>It can take a minute to arrive. Check your spam or promotions folder.</li>
        <li>The link works once and expires, so use the newest email.</li>
        <li>Wrong address? Go back and enter it again.</li>
      </ul>
      <div className={styles.actions}>
        <Link href="/login" className="kw-btn kw-btn-secondary">
          Back to sign in
        </Link>
      </div>
    </>
  );
}
