import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader, StepList } from '@/ui';
import { getServices } from '@/app/_data';
import { WatchlistPicker } from './WatchlistPicker';

export const metadata: Metadata = { title: 'Choose your watchlist' };

export default async function WatchlistSetupPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const { repo } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  const [candidates, billing] = await Promise.all([
    repo.listWatchlistCandidates(siteId).catch(() => null),
    repo.getBilling().catch(() => null),
  ]);
  return (
    <>
      <StepList
        steps={['Add domain', 'Verify ownership', 'Choose watchlist', 'First scan']}
        current={2}
      />
      <PageHeader
        title="Choose products that must stay live"
        description="Critical alerts fire when a watchlist URL returns an error or disappears from your sitemap."
      />
      <WatchlistPicker
        siteId={siteId}
        candidates={candidates}
        limit={Math.min(50, billing?.plan.maxUrls ?? 50)}
      />
    </>
  );
}
