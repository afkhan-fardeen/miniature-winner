import type { Metadata } from 'next';
import { Banner, Card, Meter, PageHeader, Stack, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { PLANS } from '@/app/_data/plans';
import { can } from '@/lib/auth';
import { BillingActions } from './BillingActions';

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
          <p style={{ fontSize: 20, fontWeight: 650, margin: 0 }}>
            {billing.plan.name}, ${billing.plan.priceUsd} a month
          </p>
          {billing.renewsAt ? (
            <p>
              Renews <Time iso={billing.renewsAt} />.
            </p>
          ) : null}
          <Stack>
            <Meter label="Sites" value={billing.sitesUsed} max={billing.plan.maxSites} />
            <Meter label="Monitored URLs" value={billing.urlsUsed} max={billing.plan.maxUrls} />
          </Stack>
        </Card>
        <Card title="Plans">
          <div
            style={{
              display: 'grid',
              gap: 12,
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            }}
          >
            {plans.map((p) => (
              <div
                key={p.tier}
                style={{
                  border: '1px solid var(--color-border, #ddd)',
                  borderRadius: 10,
                  padding: 12,
                }}
              >
                <h3 style={{ margin: 0 }}>{p.name}</h3>
                <p style={{ margin: '4px 0' }}>${p.priceUsd} a month</p>
                <p style={{ margin: '4px 0', fontSize: 13 }}>
                  {p.maxSites} {p.maxSites === 1 ? 'site' : 'sites'},{' '}
                  {p.maxUrls.toLocaleString('en-GB')} URLs, {p.historyDays}-day history
                </p>
                {canManage ? (
                  <BillingActions plan={p.tier} current={p.tier === billing.plan.tier} />
                ) : null}
              </div>
            ))}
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
