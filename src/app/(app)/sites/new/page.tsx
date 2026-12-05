import type { Metadata } from 'next';
import { Card, Icon, LinkButton, PageHeader, StepList, Banner } from '@/ui';
import { getServices } from '@/app/_data';
import { AddSiteForm } from './AddSiteForm';
import styles from '../../panels.module.css';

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
        <div className={styles.twoCol}>
          <Card title="Your store domain">
            <AddSiteForm
              initialDomain={sp.domain?.slice(0, 253) ?? ''}
              usage={billing ? `${sites.length} of ${billing.plan.maxSites} sites used` : undefined}
            />
          </Card>
          <Card title="What happens next">
            <ol className={styles.steps}>
              <li>
                <div>
                  <strong>Verify ownership</strong>
                  <span>Add a DNS TXT record or a meta tag. Takes about two minutes.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>Choose your watchlist</strong>
                  <span>Pick the products and pages that matter most.</span>
                </div>
              </li>
              <li>
                <div>
                  <strong>First scan</strong>
                  <span>We check public pages and email you if something is wrong.</span>
                </div>
              </li>
            </ol>
            <p className={styles.reassure}>
              <Icon name="shield" size={18} />
              Public pages only. We never ask for store access.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
