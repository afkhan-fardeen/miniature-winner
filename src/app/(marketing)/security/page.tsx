import type { Metadata } from 'next';
import Link from 'next/link';
import { brand } from '@/config/brand';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon, type IconName } from '@/ui';
import { FinalCta, PageHero } from '../_components/Sections';
import styles from '../marketing.module.css';
import x from '../_components/extra.module.css';

const DESC = `How ${brand.productName} handles your data: public pages only, no store access, verified ownership, scoped team roles and clear retention.`;

export const metadata: Metadata = {
  title: 'Security and trust',
  description: DESC,
  alternates: { canonical: '/security' },
  openGraph: {
    title: `Security and trust | ${brand.productName}`,
    description: DESC,
    url: '/security',
  },
};

const POINTS: [IconName, string, string][] = [
  [
    'shield',
    'No access to your store',
    'We never ask for admin credentials, API tokens or an app install. We read only what any visitor can see.',
  ],
  [
    'user',
    'Ownership is verified',
    'Recurring checks start only after a DNS TXT record or meta tag proves the domain is yours. The one-off free scan is capped and rate limited.',
  ],
  [
    'search',
    'Outbound requests are fenced',
    'Our fetcher refuses private and internal addresses and re-checks each redirect, so it cannot be pointed at anything but public sites.',
  ],
  [
    'settings',
    'Roles and audit trail',
    'Owners, admins and members have different rights. Sign-ins, ownership changes, invitations and billing changes are recorded.',
  ],
  [
    'billing',
    'Card data stays with Polar',
    'Polar is our billing provider and Merchant of Record. Plan access changes only on a signed Polar confirmation.',
  ],
  [
    'clock',
    'Clear retention',
    'History is kept for the length of your plan. Deleting an organisation is recoverable for 14 days, then permanent. Data requests are answered within 30 days.',
  ],
];

export default function SecurityPage() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <div className={styles.wrap}>
        <PageHero kicker="Trust" title="Security and trust.">
          {brand.productName} is built to need as little from you as possible.
        </PageHero>
        <ul className={x.grid3}>
          {POINTS.map(([icon, t, d]) => (
            <li key={t} className={x.tile}>
              <span className={x.tileIcon}>
                <Icon name={icon} size={20} />
              </span>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ul>
        <div
          className={styles.prose}
          style={{ marginBlockStart: 40, marginBlockEnd: 56, maxInlineSize: 760 }}
        >
          <h2>How the web app is protected</h2>
          <p>
            Sessions use secure, HTTP-only cookies. Sign-in attempts are rate limited. Every page
            ships with a strict content security policy and standard security headers. Email,
            billing and error-monitoring providers send only the data they need to do their job.
          </p>
          <h2>Report a problem</h2>
          <p>
            Found a vulnerability? Email{' '}
            <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> with the details. We
            read every report and reply quickly. See also our{' '}
            <Link href="/legal/privacy">privacy policy</Link> and{' '}
            <Link href="/bot">crawler page</Link>.
          </p>
        </div>
      </div>
      <FinalCta appUrl={appUrl} />
    </>
  );
}
