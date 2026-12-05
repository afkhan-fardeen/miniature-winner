import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banner, Card, LinkButton, NavTabs, PageHeader, Stack, Time } from '@/ui';
import { getServices } from '@/app/_data';
import { can } from '@/lib/auth';
import { DeleteSite } from './DeleteSite';

export const metadata: Metadata = { title: 'Site settings' };

const TABS = [
  ['general', 'General'],
  ['monitoring', 'Monitoring'],
  ['watchlist', 'Watchlist'],
  ['rules', 'Rules'],
  ['team', 'Team'],
] as const;

export default async function SiteSettingsPage({
  params,
}: {
  params: Promise<{ siteId: string; tab: string }>;
}) {
  const { siteId, tab } = await params;
  if (!TABS.some(([t]) => t === tab)) notFound();
  const { repo } = await getServices();
  const [site, org] = await Promise.all([repo.getSite(siteId), repo.getOrg()]);
  if (!site) notFound();
  const canManage = can(org.role, 'manage_sites');

  return (
    <>
      <PageHeader title="Settings" description={site.domain} />
      <NavTabs
        label="Settings sections"
        items={TABS.map(([t, label]) => ({
          href: `/sites/${siteId}/settings/${t}`,
          label,
          current: tab === t,
        }))}
      />
      <Stack>
        {tab === 'general' ? (
          <>
            <Card title="Domain">
              <p>{site.domain}</p>
              <p>
                {site.status === 'verified' ? (
                  <>
                    Verified <Time iso={site.verifiedAt} />.
                  </>
                ) : (
                  <>
                    Waiting for verification.{' '}
                    <Link href={`/sites/${siteId}/verify`}>Verify ownership</Link>
                  </>
                )}
              </p>
            </Card>
            {canManage ? (
              <Card title="Delete site">
                <p>
                  We stop monitoring and remove this site&apos;s history. Your plan slot is
                  released.
                </p>
                <DeleteSite siteId={siteId} domain={site.domain} />
              </Card>
            ) : (
              <Banner status="info" title="Only owners and admins can delete a site." />
            )}
          </>
        ) : null}
        {tab === 'monitoring' ? (
          <Card title="Monitoring">
            <p>
              Watchlist and top URLs are checked every 15 minutes, images and redirects every 6
              hours, and SEO plus a full sweep daily. Frequencies are set by your plan.
            </p>
          </Card>
        ) : null}
        {tab === 'watchlist' ? (
          <Card title="Watchlist">
            <p>{site.watchlistCount} URLs on the watchlist.</p>
            <LinkButton href={`/sites/${siteId}/watchlist`}>Manage watchlist</LinkButton>
          </Card>
        ) : null}
        {tab === 'rules' ? (
          <Card title="Rules">
            <p>Ignore rules and expected values appear here with their expiry. None saved yet.</p>
          </Card>
        ) : null}
        {tab === 'team' ? (
          <Card title="Team">
            <p>Members and roles are managed at the organisation level.</p>
            <LinkButton href="/settings/organisation">Open organisation settings</LinkButton>
          </Card>
        ) : null}
      </Stack>
    </>
  );
}
