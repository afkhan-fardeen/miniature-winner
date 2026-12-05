import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader, Pill, Stack } from '@/ui';
import { getServices } from '@/app/_data';
import styles from '../../panels.module.css';

export const metadata: Metadata = { title: 'Organisation' };

export default async function OrganisationPage() {
  const { repo, session } = await getServices();
  const org = await repo.getOrg();
  return (
    <>
      <PageHeader
        title="Organisation"
        description="Your tenant. Sites, members and billing belong to it."
      />
      <Stack>
        <Card title="Details">
          <ul className={styles.rows}>
            <li>
              <div className={styles.rowText}>
                <strong>Name</strong>
                <p className={styles.muted}>Shown in emails and on invoices.</p>
              </div>
              <span>{org.name}</span>
            </li>
            <li>
              <div className={styles.rowText}>
                <strong>Your role</strong>
                <p className={styles.muted}>Roles decide who can edit watchlists and billing.</p>
              </div>
              <Pill tone="info">{org.role}</Pill>
            </li>
          </ul>
        </Card>
        <Card title="Members">
          <table className={styles.table} aria-label="Members">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <span className={styles.who}>
                    <span className={styles.miniAvatar} aria-hidden>
                      {(session.email[0] ?? '?').toUpperCase()}
                    </span>
                    {session.email}
                  </span>
                </td>
                <td>
                  <Pill tone="info">{org.role}</Pill>
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Card title="Invitations">
          <EmptyState title="Invitations are coming soon" illustration="empty">
            For now your organisation has one member. Teammates will be invited by email.
          </EmptyState>
        </Card>
      </Stack>
    </>
  );
}
