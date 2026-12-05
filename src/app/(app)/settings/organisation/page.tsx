import type { Metadata } from 'next';
import { Card, PageHeader, Pill, Stack } from '@/ui';
import { can } from '@/lib/auth';
import { MembersPanel } from './MembersPanel';
import { getServices } from '@/app/_data';
import styles from '../../panels.module.css';

export const metadata: Metadata = { title: 'Organisation' };

export default async function OrganisationPage() {
  const { repo, members: svc } = await getServices();
  const org = await repo.getOrg();
  const [members, invites] = await Promise.all([
    svc.listMembers().catch(() => []),
    svc.listInvites().catch(() => []),
  ]);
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
        <MembersPanel
          members={members}
          invites={invites}
          canManage={can(org.role, 'manage_members')}
        />
      </Stack>
    </>
  );
}
