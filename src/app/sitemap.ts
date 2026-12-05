import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { brand } from '@/config/brand';
import { hostConfigFromEnv, hostKind } from '@/lib/auth';

const MARKETING_PATHS = [
  '',
  '/how-monitoring-works',
  '/pricing',
  '/security',
  '/scan',
  '/bot',
  '/docs/verify-domain',
  '/legal/privacy',
  '/legal/terms',
];

/** sitemap.xml per host. The app and preview hosts publish none. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const kind = hostKind((await headers()).get('host'), hostConfigFromEnv());
  if (kind === 'company')
    return [{ url: `${brand.parentUrl}/`, changeFrequency: 'monthly', priority: 1 }];
  if (kind === 'marketing') {
    return MARKETING_PATHS.map((p) => ({
      url: `${brand.marketingUrl}${p || '/'}`,
      changeFrequency: 'monthly' as const,
      priority: p === '' ? 1 : 0.7,
    }));
  }
  return [];
}
