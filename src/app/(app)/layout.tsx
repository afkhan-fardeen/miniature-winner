import type { ReactNode } from 'react';
import { AppShell, Button, type NavItem, type ShellSite } from '@/ui';
import { getServices } from '@/app/_data';
import { signOut } from '../(auth)/actions';

// Authenticated and per-request (nonce CSP, cookies).
export const dynamic = 'force-dynamic';

const NAV: NavItem[] = [
  { href: '/sites/:site/overview', label: 'Overview', shortcut: 'o' },
  { href: '/sites/:site/issues', label: 'Issues', shortcut: 'i' },
  { href: '/sites/:site/watchlist', label: 'Watchlist', shortcut: 'w' },
  { href: '/sites/:site/resources', label: 'Resources', shortcut: 'r' },
  { href: '/sites/:site/notifications', label: 'Notifications', shortcut: 'n' },
  { href: '/sites/:site/settings/general', label: 'Settings', shortcut: 's' },
];
const FOOTER: NavItem[] = [{ href: '/settings/billing', label: 'Billing', shortcut: 'b' }];

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { repo, session } = await getServices();
  const [sites, billing] = await Promise.all([
    repo.listSites(),
    repo.getBilling().catch(() => null),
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
    <AppShell
      nav={NAV}
      footerNav={FOOTER}
      sites={shellSites}
      canAddSite={!atLimit}
      limitHint={atLimit ? 'plan limit reached' : undefined}
      account={
        <form action={signOut} style={{ display: 'grid', gap: 6, paddingInline: 10 }}>
          <span style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{session.email}</span>
          <Button type="submit" label="Sign out" variant="ghost" />
        </form>
      }
    >
      {children}
    </AppShell>
  );
}
