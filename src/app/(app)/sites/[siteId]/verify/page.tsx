import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { PageHeader, StepList } from '@/ui';
import { getServices } from '@/app/_data';
import { isFixtureMode } from '@/lib/auth/mode';
import { instructionsFor } from '@/app/_data/ports';
import { VerifyPanel } from './VerifyPanel';

export const metadata: Metadata = { title: 'Verify ownership' };

export default async function VerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const { repo } = await getServices();
  const site = await repo.getSite(siteId);
  if (!site) notFound();
  if (site.status === 'verified') redirect(`/sites/${siteId}/watchlist/setup`);
  const v = await repo.getVerification(siteId);
  if (!v) notFound();
  const ins = instructionsFor(v.host, v.token);
  return (
    <>
      <StepList
        steps={['Add domain', 'Verify ownership', 'Choose watchlist', 'First scan']}
        current={1}
      />
      <PageHeader
        title={`Verify ${site.domain}`}
        description="Prove you own this store with a DNS record or a meta tag. Until then we can only run a limited one-off scan."
      />
      <VerifyPanel
        siteId={siteId}
        isMyshopify={site.domain.endsWith('.myshopify.com')}
        dns={ins.dns}
        metaSnippet={ins.meta.snippet}
        {...(isFixtureMode() && sp.automs
          ? { autoIntervalMs: Math.max(400, Number(sp.automs) || 10_000) }
          : {})}
      />
    </>
  );
}
