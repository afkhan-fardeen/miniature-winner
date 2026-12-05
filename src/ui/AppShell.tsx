'use client';

import { brand } from '@/config/brand';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FormDialog } from './FormDialog';
import { Icon, type IconName } from './brand/Icon';
import { Logo, LogoMark } from './brand/Logo';
import { ThemeToggle } from './ThemeToggle';
import { BottomTabBar, MobileSiteSwitcher, type MobileLink, type MobileTab } from './MobileNav';
import styles from './ui.module.css';

export interface NavItem {
  href: string;
  label: string;
  icon?: IconName;
  /** Second key of the `g` chord. */
  shortcut?: string;
  count?: number;
  countLabel?: string;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

export interface ShellSite {
  id: string;
  domain: string;
  /** Plain-text status for the dot, read by screen readers. */
  statusText: string;
  tone: 'ok' | 'warn' | 'bad';
  issues: number;
}

function dotClass(t: ShellSite['tone']) {
  return `${styles.statusDot} ${t === 'warn' ? styles.dotWarn : t === 'bad' ? styles.dotBad : ''}`;
}

function SiteSwitcher({
  sites,
  currentId,
  canAdd,
  limitHint,
}: {
  sites: ShellSite[];
  currentId: string | undefined;
  canAdd: boolean;
  limitHint?: string;
}) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDetailsElement>(null);
  const current = sites.find((s) => s.id === currentId) ?? sites[0];
  const shown = sites.filter((s) => s.domain.includes(q.toLowerCase()));
  return (
    <details className={styles.siteSwitch} ref={ref}>
      <summary aria-label="Switch site">
        {current ? (
          <>
            <span className={styles.siteFav} aria-hidden>
              {current.domain[0]}
            </span>
            <span className={styles.siteMeta}>
              <span className={styles.siteName}>
                <span className={styles.srOnly}>Site: </span>
                {current.domain}
              </span>
              <span className={styles.siteState}>
                <span className={dotClass(current.tone)} aria-hidden />
                {current.statusText}
              </span>
            </span>
            <Icon
              name="chevronDown"
              size={14}
              style={{ marginInlineStart: 'auto', opacity: 0.7 }}
            />
          </>
        ) : (
          <span className={styles.siteName}>No sites yet</span>
        )}
      </summary>
      {sites.length > 8 ? (
        <input
          type="search"
          aria-label="Search sites"
          className={styles.input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ inlineSize: 'calc(100% - 12px)', margin: 6 }}
        />
      ) : null}
      <ul className={styles.nav} aria-label="Sites">
        {shown.map((s) => (
          <li key={s.id}>
            <Link
              href={`/sites/${s.id}/overview`}
              className={styles.navLink}
              onClick={() => ref.current?.removeAttribute('open')}
            >
              <span className={dotClass(s.tone)} aria-hidden />
              <span className={styles.navLabel}>{s.domain}</span>
              <span className={styles.srOnly}>{s.statusText}</span>
            </Link>
          </li>
        ))}
        <li>
          {canAdd ? (
            <Link href="/sites/new" className={styles.navLink}>
              <Icon name="plus" size={16} />
              <span className={styles.navLabel}>Add site</span>
            </Link>
          ) : (
            <span className={styles.navLink} aria-disabled="true">
              <Icon name="plus" size={16} />
              <span className={styles.navLabel}>Add site{limitHint ? ` (${limitHint})` : ''}</span>
            </span>
          )}
        </li>
      </ul>
    </details>
  );
}

export function AppShell({
  nav,
  footerNav,
  sites,
  canAddSite,
  limitHint,
  account,
  email,
  orgName,
  children,
}: {
  /** hrefs may contain `:site`, replaced with the current site id. */
  nav: NavItem[];
  footerNav: NavItem[];
  sites: ShellSite[];
  canAddSite: boolean;
  limitHint?: string;
  account: ReactNode;
  email?: string;
  /** Shown under the site switcher; links to organisation settings. */
  orgName?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const fromPath = /^\/sites\/([^/]+)/.exec(pathname)?.[1];
  const currentId = fromPath && fromPath !== 'new' ? fromPath : sites[0]?.id;
  const currentSite = sites.find((s) => s.id === currentId);
  const resolve = (items: NavItem[]): NavItem[] =>
    items.map((n) => ({
      ...n,
      href: n.href.replace(':site', currentId ?? 'new'),
      ...(n.href.endsWith('/issues') && currentSite
        ? { count: currentSite.issues, countLabel: 'open issues' }
        : {}),
    }));
  const navItems = resolve(nav);
  const footerItems = resolve(footerNav);
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const [palette, setPalette] = useState(false);
  const [pq, setPq] = useState('');
  const first = useRef(true);
  const chord = useRef(0);

  // Route change: close drawer, move focus to the page h1 (A11Y-04).
  const lastTitle = useRef<Element | null>(null);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      lastTitle.current = document.querySelector('[data-page-title]');
      return;
    }
    // The new page may stream in after the path changes: wait for a different h1, then focus it.
    const prev = lastTitle.current;
    const focusNew = () => {
      const h1 = document.querySelector<HTMLElement>('[data-page-title]');
      if (h1 && h1 !== prev) {
        lastTitle.current = h1;
        h1.focus();
        return true;
      }
      return false;
    };
    if (focusNew()) return;
    const mo = new MutationObserver(() => {
      if (focusNew()) mo.disconnect();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const t = setTimeout(() => mo.disconnect(), 4000);
    return () => {
      mo.disconnect();
      clearTimeout(t);
    };
  }, [pathname]);

  // Keyboard shortcuts: g then a letter; ? for help; off while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPq('');
        setPalette(true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === '?') {
        setHelp(true);
        return;
      }
      if (e.key === '/') {
        const f = document.querySelector<HTMLElement>('[data-filter-input]');
        if (f) {
          e.preventDefault();
          f.focus();
        }
        return;
      }
      const now = Date.now();
      if (e.key === 'g') {
        chord.current = now;
        return;
      }
      if (chord.current && now - chord.current < 1500) {
        const hit = [...navItems, ...footerItems].find((n) => n.shortcut === e.key);
        chord.current = 0;
        if (hit) router.push(hit.href);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navItems, footerItems, router]);

  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const renderItem = (n: NavItem) => (
    <li key={n.href}>
      <Link
        href={n.href}
        title={n.label}
        className={`${styles.navLink} ${active(n.href) ? styles.navActive : ''}`}
        aria-current={active(n.href) ? 'page' : undefined}
      >
        {n.icon ? <Icon name={n.icon} size={18} /> : null}
        <span className={styles.navLabel}>{n.label}</span>
        {n.count ? (
          <span className={styles.count}>
            {n.count}
            <span className={styles.srOnly}> {n.countLabel ?? 'items'}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
  const targets = [
    ...navItems.map((n) => ({
      href: n.href,
      label: n.label,
      icon: n.icon ?? ('arrow' as IconName),
      group: 'Pages',
    })),
    ...footerItems.map((n) => ({
      href: n.href,
      label: n.label,
      icon: n.icon ?? ('arrow' as IconName),
      group: 'Pages',
    })),
    ...sites.map((x) => ({
      href: `/sites/${x.id}/overview`,
      label: `Open ${x.domain}`,
      icon: 'overview' as IconName,
      group: 'Sites',
    })),
    { href: '/help', label: 'Help', icon: 'help' as IconName, group: 'Pages' },
  ].filter((t) => t.label.toLowerCase().includes(pq.toLowerCase()));
  const initial = (email ?? '?')[0]?.toUpperCase();
  const TAB_LABELS = ['Overview', 'Issues', 'Watchlist', 'Resources'];
  const tabs: MobileTab[] = TAB_LABELS.flatMap((l) => {
    const n = navItems.find((x) => x.label === l);
    return n
      ? [
          {
            href: n.href,
            label: n.label,
            icon: n.icon ?? ('arrow' as IconName),
            count: n.count,
            countLabel: n.countLabel,
          },
        ]
      : [];
  });
  const more: MobileLink[] = [
    ...navItems.filter((n) => !TAB_LABELS.includes(n.label)),
    ...footerItems,
  ].map((n) => ({ href: n.href, label: n.label, icon: n.icon ?? ('arrow' as IconName) }));
  more.push(
    { href: '/settings/organisation', label: 'Organisation and members', icon: 'user' },
    { href: '/settings/account', label: 'Account', icon: 'settings' },
    { href: '/help', label: 'Help', icon: 'help' },
  );

  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <aside id="app-sidebar" className={styles.sidebar}>
        <Link href="/sites" className={styles.brand} aria-label={`${brand.productName} home`}>
          <span className={styles.brandWord}>
            <Logo size={26} />
          </span>
        </Link>
        <div>
          <SiteSwitcher
            sites={sites}
            currentId={currentId}
            canAdd={canAddSite}
            limitHint={limitHint}
          />
        </div>
        {orgName ? (
          <Link
            href="/settings/organisation"
            className={styles.orgRow}
            title="Organisation settings"
          >
            <span className={styles.srOnly}>Organisation: </span>
            <Icon name="user" size={14} />
            <span className={styles.navLabel}>{orgName}</span>
          </Link>
        ) : null}
        <nav aria-label="Primary">
          <ul className={styles.nav}>{navItems.map(renderItem)}</ul>
        </nav>
        <nav aria-label="Account and help" className={styles.sidebarFooter}>
          <ul className={styles.nav}>
            <li>
              <Link
                href="/help"
                title="Help"
                className={`${styles.navLink} ${active('/help') ? styles.navActive : ''}`}
              >
                <Icon name="help" size={18} />
                <span className={styles.navLabel}>Help</span>
              </Link>
            </li>
            {footerItems.map(renderItem)}
          </ul>
          <div className={styles.account}>
            <span className={styles.avatar} aria-hidden>
              {initial}
            </span>
            <span className={styles.accountMail}>{email}</span>
          </div>
          <ThemeToggle />
          {account}
        </nav>
      </aside>
      <div className={styles.contentCol}>
        <div className={styles.topbar}>
          <Link
            href="/sites"
            className={styles.topbarBrand}
            aria-label={`${brand.productName} home`}
          >
            <LogoMark size={26} />
          </Link>
          <div className={styles.topbarSite}>
            <MobileSiteSwitcher
              sites={sites}
              currentId={currentId}
              canAdd={canAddSite}
              limitHint={limitHint}
            />
          </div>
          <span className={styles.topbarSpacer} />
          <button
            type="button"
            className={styles.jump}
            onClick={() => {
              setPq('');
              setPalette(true);
            }}
            aria-label="Jump to a page or site"
          >
            <Icon name="search" size={16} />
            <span className={styles.jumpText}>Jump to...</span>
            <kbd aria-hidden>Ctrl K</kbd>
          </button>
          {currentSite ? (
            <Link
              href={`/sites/${currentSite.id}/notifications`}
              className={styles.bellBtn}
              aria-label="Notifications"
            >
              <Icon name="notifications" size={18} />
            </Link>
          ) : null}
        </div>
        <main id="main" className={styles.main}>
          {children}
        </main>
      </div>
      <BottomTabBar tabs={tabs} more={more} account={account} email={email} />
      <FormDialog isOpen={palette} onOpenChange={setPalette} title="Jump to">
        <div className={styles.palette}>
          <input
            type="search"
            aria-label="Search pages and sites"
            className={styles.input}
            value={pq}
            onChange={(e) => setPq(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && targets[0]) {
                setPalette(false);
                router.push(targets[0].href);
              }
            }}
          />
          <ul className={styles.paletteList}>
            {targets.length === 0 ? <li style={{ padding: 10 }}>No matches</li> : null}
            {targets.map((t, i) => (
              <li key={t.href + t.label}>
                <button
                  type="button"
                  className={styles.paletteItem}
                  data-first={i === 0 ? '' : undefined}
                  onClick={() => {
                    setPalette(false);
                    router.push(t.href);
                  }}
                >
                  <Icon name={t.icon} size={17} />
                  {t.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </FormDialog>
      <FormDialog isOpen={help} onOpenChange={setHelp} title="Keyboard shortcuts">
        <dl
          style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', margin: 0 }}
        >
          {navItems
            .filter((n) => n.shortcut)
            .map((n) => (
              <div key={n.href} style={{ display: 'contents' }}>
                <dt>
                  <kbd>g</kbd> then <kbd>{n.shortcut}</kbd>
                </dt>
                <dd style={{ margin: 0 }}>{n.label}</dd>
              </div>
            ))}
          <dt>
            <kbd>/</kbd>
          </dt>
          <dd style={{ margin: 0 }}>Focus filter</dd>
          <dt>
            <kbd>?</kbd>
          </dt>
          <dd style={{ margin: 0 }}>This list</dd>
        </dl>
      </FormDialog>
    </div>
  );
}
