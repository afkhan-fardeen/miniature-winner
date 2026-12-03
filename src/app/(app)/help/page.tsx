import type { Metadata } from 'next';
import { Card, PageHeader, Stack } from '@/ui';

export const metadata: Metadata = { title: 'Help' };

export default function HelpPage() {
  return (
    <>
      <PageHeader title="Help" description="Short answers and where to go next." />
      <Stack>
        <Card title="Verify your domain">
          Add a DNS TXT record or a meta tag so we can confirm you own the store. See the
          verification guide on the marketing site.
        </Card>
        <Card title="What we access">
          Klyroo only reads public pages. We never ask for store access.
        </Card>
        <Card title="Contact">Email support@useklyroo.com and include the site domain.</Card>
      </Stack>
    </>
  );
}
