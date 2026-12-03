import type { Metadata } from 'next';
import { Card, LinkButton, PageHeader, StepList, Banner } from '@/ui';
import { getServices } from '@/app/_data';
import { AddSiteForm } from './AddSiteForm';

export const metadata: Metadata = { title: 'Add a site' };

export default async function NewSitePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const { repo } = await getServices('/sites/new');
  const [sites, billing] = await Promise.all([
    repo.listSites(),
    repo.getBilling().catch(() => null),
  ]);
  const atLimit = billing ? sites.length >= billing.plan.maxSites : false;
  return (
    <>
      <StepList
        steps={['Add domain', 'Verify ownership', 'Choose watchlist', 'First scan']}
        current={0}
      />
      <PageHeader
        title="Add your store"
        description="Enter the domain customers visit. We only read public pages."
      />
      {atLimit && billing ? (
        <Card>
          <Banner
            status="warning"
            title={`You're using ${sites.length} of ${billing.plan.maxSites} sites.`}
            description="Upgrade to add another site."
          />
          <p>
            <LinkButton href="/settings/billing" primary>
              See plans
            </LinkButton>
          </p>
        </Card>
      ) : (
        <Card>
          <AddSiteForm
            initialDomain={sp.domain?.slice(0, 253) ?? ''}
            usage={billing ? `${sites.length} of ${billing.plan.maxSites} sites used` : undefined}
          />
        </Card>
      )}
    </>
  );
}
