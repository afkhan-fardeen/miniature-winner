import type { Metadata } from 'next';
import { Button, Card, Icon, PageHeader, Pill, Stack, ThemeToggle } from '@/ui';
import { getServices } from '@/app/_data';
import { signOut } from '../../../(auth)/actions';
import styles from '../../panels.module.css';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const { session, repo } = await getServices();
  const org = await repo.getOrg();
  return (
    <>
      <PageHeader title="Account" description="Your sign-in and how Sentinel looks for you." />
      <Stack>
        <Card title="Profile">
          <div className={styles.profile}>
            <span className={styles.bigAvatar} aria-hidden>
              {(session.email[0] ?? '?').toUpperCase()}
            </span>
            <div>
              <strong>{session.email}</strong>
              <small>
                <Pill tone="info">{org.role}</Pill> in {org.name}
              </small>
            </div>
          </div>
        </Card>
        <Card title="Appearance">
          <ul className={styles.rows}>
            <li>
              <div className={styles.rowText}>
                <strong>Theme</strong>
                <p className={styles.muted}>
                  Light is the default. System follows your device, Dark is easy on the eyes at
                  night. Saved in this browser.
                </p>
              </div>
              <ThemeToggle />
            </li>
          </ul>
        </Card>
        <Card title="Sign-in">
          <ul className={styles.rows}>
            <li>
              <div className={styles.rowText}>
                <strong>Password</strong>
                <p className={styles.muted}>
                  To change it, sign out and use Forgot password on the sign-in page.
                </p>
              </div>
            </li>
            <li>
              <div className={styles.rowText}>
                <strong>Sign out</strong>
                <p className={styles.muted}>End this session on this device.</p>
              </div>
              <form action={signOut}>
                <Button type="submit" label="Sign out" variant="secondary" />
              </form>
            </li>
          </ul>
          <p className={styles.reassure}>
            <Icon name="shield" size={18} />
            Sentinel only reads public pages. We never ask for store access.
          </p>
        </Card>
      </Stack>
    </>
  );
}
