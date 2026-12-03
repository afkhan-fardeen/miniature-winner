import type { Metadata } from 'next';
import { Card, PageHeader } from '@/ui';
import { getServices } from '@/app/_data';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const { session } = await getServices();
  return (
    <>
      <PageHeader title="Account" />
      <Card title="Sign-in">
        <p>Signed in as {session.email}.</p>
        <p>To change your password, sign out and use Forgot password on the sign-in page.</p>
      </Card>
    </>
  );
}
