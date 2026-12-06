import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHeader, StepList } from '@/ui';
import { getServices } from '@/app/_data';
import { ScanProgressPanel } from './ScanProgressPanel';

export const metadata: Metadata = { title: 'First scan' };

export default async function ScanPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  const { repo, scans } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  let initial = await scans.getProgress(siteId);
  // A verified site that never started scanning (e.g. onboarding was left early): start it now. Idempotent.
  if (initial.state === 'not_started') {
    await scans.startFirstScan(siteId).catch(() => undefined);
    initial = await scans.getProgress(siteId);
  }
  return (
    <>
      <StepList
        steps={['Add domain', 'Verify ownership', 'Choose watchlist', 'First scan']}
        current={3}
      />
      <PageHeader
        title="Scanning your store"
        description={`First scan of ${site.domain}. This usually takes a few minutes.`}
      />
      <ScanProgressPanel siteId={siteId} initial={initial} />
    </>
  );
}
