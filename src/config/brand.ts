/**
 * Single source of truth for product naming and hosts. Every user-visible product name, URL, support
 * address and the crawler user agent come from here, so renaming the product or moving hosts later
 * is config plus DNS only. Hosts are fed by NEXT_PUBLIC_MARKETING_URL and NEXT_PUBLIC_APP_URL
 * (NEXT_PUBLIC_PARENT_URL for the company site). No other module hard-codes a host.
 *
 * Pure module: no imports, safe in the proxy, next.config.ts, emails, client and server components.
 * `process.env.NEXT_PUBLIC_*` is referenced literally so Next inlines it into client bundles.
 */

/** Production defaults, used when the env vars are unset. */
export const DEFAULT_MARKETING_URL = 'https://watch.useklyroo.com';
export const DEFAULT_APP_URL = 'https://app.watch.useklyroo.com';
export const DEFAULT_PARENT_URL = 'https://useklyroo.com';

export interface BrandConfig {
  /** Full product name. Always "Klyroo Sentinel" in running copy. */
  productName: string;
  /** Second and later mentions in the same piece of copy. */
  productShortName: string;
  /** Parent company. */
  companyName: string;
  tagline: string;
  description: string;
  marketingUrl: string;
  appUrl: string;
  /** Company landing page (useklyroo.com). */
  parentUrl: string;
  supportEmail: string;
  /** Mail sending domain used by the From addresses. */
  mailDomain: string;
  botUrl: string;
  /** Crawler user agent token, product name without spaces. */
  botName: string;
  userAgent: string;
}

const strip = (u: string) => u.replace(/\/+$/, '');

export interface BrandEnv {
  NEXT_PUBLIC_MARKETING_URL?: string | undefined;
  NEXT_PUBLIC_APP_URL?: string | undefined;
  NEXT_PUBLIC_PARENT_URL?: string | undefined;
}

export function brandConfig(env: BrandEnv): BrandConfig {
  const marketingUrl = strip(env.NEXT_PUBLIC_MARKETING_URL || DEFAULT_MARKETING_URL);
  const appUrl = strip(env.NEXT_PUBLIC_APP_URL || DEFAULT_APP_URL);
  const parentUrl = strip(env.NEXT_PUBLIC_PARENT_URL || DEFAULT_PARENT_URL);
  const botUrl = `${marketingUrl}/bot`;
  const botName = 'KlyrooSentinel';
  return {
    productName: 'Klyroo Sentinel',
    productShortName: 'Sentinel',
    companyName: 'Klyroo',
    tagline: 'Know when something breaks in your Shopify store.',
    description:
      'Know when something breaks in your Shopify store. Public pages only, no store access.',
    marketingUrl,
    appUrl,
    parentUrl,
    supportEmail: 'support@useklyroo.com',
    mailDomain: 'mail.useklyroo.com',
    botUrl,
    botName,
    userAgent: `${botName}/1.0 (+${botUrl})`,
  };
}

/** Resolved from the environment at module load. */
export const brand: BrandConfig = brandConfig({
  NEXT_PUBLIC_MARKETING_URL: process.env.NEXT_PUBLIC_MARKETING_URL,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_PARENT_URL: process.env.NEXT_PUBLIC_PARENT_URL,
});

/** Host (no scheme) of a URL, lower-case, or '' when it does not parse. */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}
