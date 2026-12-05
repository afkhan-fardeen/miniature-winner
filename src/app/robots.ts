import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { brand } from '@/config/brand';
import { hostConfigFromEnv, hostKind } from '@/lib/auth';

/** robots.txt per host: company and marketing are crawlable, the app and unknown hosts (previews) are not. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const cfg = hostConfigFromEnv();
  const kind = hostKind((await headers()).get('host'), cfg);
  if (kind === 'company') {
    return { rules: [{ userAgent: '*', allow: '/' }], sitemap: `${brand.parentUrl}/sitemap.xml` };
  }
  if (kind === 'marketing') {
    return {
      rules: [{ userAgent: '*', allow: '/', disallow: ['/scan/'] }],
      sitemap: `${brand.marketingUrl}/sitemap.xml`,
    };
  }
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
