import { redirect } from 'next/navigation';

export default async function SiteIndex({ params }: { params: Promise<{ siteId: string }> }) {
  redirect(`/sites/${(await params).siteId}/overview`);
}
