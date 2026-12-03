import type { Metadata } from 'next';
import { Card, PageHeader, Stack } from '@/ui';
import { getServices } from '@/app/_data';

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
          <p>Name: {org.name}</p>
          <p>Your role: {org.role}</p>
        </Card>
        <Card title="Members">
          <table aria-label="Members" style={{ inlineSize: '100%' }}>
            <thead>
              <tr>
                <th scope="col" style={{ textAlign: 'start' }}>
                  Email
                </th>
                <th scope="col" style={{ textAlign: 'start' }}>
                  Role
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{session.email}</td>
                <td>{org.role}</td>
              </tr>
            </tbody>
          </table>
          <p>Invitations are coming soon.</p>
        </Card>
      </Stack>
    </>
  );
}
