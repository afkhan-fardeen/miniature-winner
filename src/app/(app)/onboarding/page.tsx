import { redirect } from 'next/navigation';
import { getServices } from '@/app/_data';

/** Resumes at the first incomplete wizard step (progress is server-side). */
export default async function OnboardingPage() {
  const { repo } = await getServices();
  const sites = await repo.listSites();
  const pending = sites.find((s) => s.status === 'pending_verification');
  if (pending) redirect(`/sites/${pending.id}/verify`);
  const unscanned = sites.find((s) => s.status === 'verified' && s.lastScanAt === null);
  if (unscanned) redirect(`/sites/${unscanned.id}/watchlist/setup`);
  if (sites[0]) redirect(`/sites/${sites[0].id}/overview`);
  redirect('/sites/new');
}
