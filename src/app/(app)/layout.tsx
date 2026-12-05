import type { ReactNode } from 'react';
import type { Viewport } from 'next';
import { headers } from 'next/headers';
import { AppShell, Button, ThemeScript, type NavItem, type ShellSite } from '@/ui';
import { getServices } from '@/app/_data';
import { signOut } from '../(auth)/actions';

/** Edge-to-edge on phones (safe-area insets are padded back in), status bar colour per scheme. */
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eaeaea' },
    { media: '(prefers-color-scheme: dark)', color: '#0d0d0d' },
  ],
};

// Authenticated and per-request (nonce CSP, cookies).
export const dynamic = 'force-dynamic';

const NAV: NavItem[] = [
  { href: '/sites/:site/overview', label: 'Overview', icon: 'overview', shortcut: 'o' },
  { href: '/sites/:site/issues', label: 'Issues', icon: 'issues', shortcut: 'i' },
  { href: '/sites/:site/watchlist', label: 'Watchlist', icon: 'watchlist', shortcut: 'w' },
  { href: '/sites/:site/resources', label: 'Resources', icon: 'resources', shortcut: 'r' },
  {
    href: '/sites/:site/notifications',
    label: 'Notifications',
    icon: 'notifications',
    shortcut: 'n',
  },
  { href: '/sites/:site/settings/general', label: 'Settings', icon: 'settings', shortcut: 's' },
];
const FOOTER: NavItem[] = [
  { href: '/settings/billing', label: 'Billing', icon: 'billing', shortcut: 'b' },
];

export default async function AppLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const { repo, session } = await getServices();
  const [sites, billing, org] = await Promise.all([
    repo.listSites(),
    repo.getBilling().catch(() => null),
    repo.getOrg().catch(() => null),
  ]);
  const shellSites: ShellSite[] = sites.map((s) => ({
    id: s.id,
    domain: s.domain,
    issues: s.openIssues,
    tone: s.status !== 'verified' ? 'warn' : s.criticalIssues > 0 ? 'bad' : 'ok',
    statusText:
      s.status !== 'verified'
        ? 'Waiting for verification'
        : s.criticalIssues > 0
          ? `${s.criticalIssues} critical issues`
          : 'Healthy',
  }));
  const atLimit = billing ? sites.length >= billing.plan.maxSites : false;
  return (
    <>
      <ThemeScript nonce={nonce} />
      <AppShell
        nav={NAV}
        footerNav={FOOTER}
        sites={shellSites}
        canAddSite={!atLimit}
        limitHint={atLimit ? 'plan limit reached' : undefined}
        email={session.email}
        {...(org ? { orgName: org.name } : {})}
        account={
          <form action={signOut} style={{ display: 'grid' }}>
            <Button type="submit" label="Sign out" variant="ghost" size="sm" />
          </form>
        }
      >
        {children}
      </AppShell>
    </>
  );
}
