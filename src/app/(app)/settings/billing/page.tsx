import type { Metadata } from 'next';
import { Banner, Card, Icon, Meter, PageHeader, Stack, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { PLANS } from '@/app/_data/plans';
import { can } from '@/lib/auth';
import { BillingActions } from './BillingActions';
import styles from './billing.module.css';

export const metadata: Metadata = { title: 'Billing' };

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const sp = await searchParams;
  const { repo } = await getServices();
  const [org, billing] = await Promise.all([repo.getOrg(), repo.getBilling().catch(() => null)]);
  if (!billing) {
    return (
      <>
        <PageHeader title="Billing" />
        <Banner
          status="error"
          title="We couldn't load billing"
          description="Reload the page, or contact support if it keeps happening."
        />
      </>
    );
  }
  const canManage = can(org.role, 'manage_billing');
  const plans = Object.values(PLANS);
  return (
    <>
      <PageHeader title="Billing" description="Plan, usage and invoices." />
      <Stack>
        {sp.checkout === 'return' || billing.confirmingPayment ? (
          <Banner
            status="info"
            title="Confirming your payment"
            description="Your plan updates when payment is confirmed. This can take up to a minute. We never grant access from the checkout page alone."
          />
        ) : null}
        {billing.state === 'trialing' ? (
          <Banner status="info" title={`Trial: ${billing.trialDaysLeft ?? 0} days left`} />
        ) : null}
        {billing.state === 'grace' ? (
          <Banner
            status="warning"
            title="Payment failed"
            description="Update your payment method to avoid interruption."
          />
        ) : null}
        {billing.state === 'restricted' ? (
          <Banner
            status="error"
            title="Your plan is restricted"
            description="Monitoring is paused until payment is resolved."
          />
        ) : null}
        <Card title="Current plan">
          <div className={styles.current}>
            <div>
              <p className={styles.planName}>{billing.plan.name}</p>
              <p style={{ margin: '4px 0 0', color: 'var(--kw-ink-2)' }}>
                ${billing.plan.priceUsd} a month
                {billing.renewsAt ? (
                  <>
                    . Renews <Time iso={billing.renewsAt} />.
                  </>
                ) : null}
              </p>
            </div>
            <Stack>
              <Meter label="Sites" value={billing.sitesUsed} max={billing.plan.maxSites} />
              <Meter label="Monitored URLs" value={billing.urlsUsed} max={billing.plan.maxUrls} />
            </Stack>
          </div>
        </Card>
        <Card title="Plans">
          <div className={styles.plans}>
            {plans.map((p) => {
              const cur = p.tier === billing.plan.tier;
              return (
                <div key={p.tier} className={`${styles.plan} ${cur ? styles.planCurrent : ''}`}>
                  <h3>
                    {p.name}
                    {cur ? <span className={styles.tag}>Current</span> : null}
                  </h3>
                  <p className={styles.price}>
                    ${p.priceUsd}
                    <small> a month</small>
                  </p>
                  <ul className={styles.facts}>
                    <li>
                      <Icon name="check" size={15} strokeWidth={2.25} />
                      {p.maxSites} {p.maxSites === 1 ? 'site' : 'sites'}
                    </li>
                    <li>
                      <Icon name="check" size={15} strokeWidth={2.25} />
                      {p.maxUrls.toLocaleString('en-GB')} monitored URLs
                    </li>
                    <li>
                      <Icon name="check" size={15} strokeWidth={2.25} />
                      {p.historyDays}-day history
                    </li>
                  </ul>
                  {canManage ? <BillingActions plan={p.tier} current={cur} /> : null}
                </div>
              );
            })}
          </div>
          {!canManage ? <p>Only the organisation owner can change the plan.</p> : null}
        </Card>
        {canManage ? (
          <Card title="Payment and invoices">
            <p>Manage your payment method and download invoices in the Polar customer portal.</p>
            <BillingActions portal />
          </Card>
        ) : null}
      </Stack>
    </>
  );
}
