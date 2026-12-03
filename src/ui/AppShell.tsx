'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FormDialog } from './FormDialog';
import styles from './ui.module.css';

export interface NavItem {
  href: string;
  label: string;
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
  const current = sites.find((s) => s.id === currentId) ?? sites[0];
  const shown = sites.filter((s) => s.domain.includes(q.toLowerCase()));
  return (
    <details>
      <summary className={styles.navLink} style={{ cursor: 'pointer', listStyle: 'none' }}>
        <span>
          {current ? (
            <>
              <span
                className={`${styles.statusDot} ${current.tone === 'warn' ? styles.dotWarn : current.tone === 'bad' ? styles.dotBad : ''}`}
                aria-hidden
              />
              <span className={styles.srOnly}>Status: {current.statusText}. Site: </span>
              {current.domain}
            </>
          ) : (
            'No sites yet'
          )}
        </span>
      </summary>
      {sites.length > 8 ? (
        <input
          type="search"
          aria-label="Search sites"
          className={styles.input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ inlineSize: '100%', marginBlock: 6 }}
        />
      ) : null}
      <ul className={styles.nav} aria-label="Sites">
        {shown.map((s) => (
          <li key={s.id}>
            <Link href={`/sites/${s.id}/overview`} className={styles.navLink}>
              <span>
                <span
                  className={`${styles.statusDot} ${s.tone === 'warn' ? styles.dotWarn : s.tone === 'bad' ? styles.dotBad : ''}`}
                  aria-hidden
                />
                {s.domain}
              </span>
              <span className={styles.srOnly}>{s.statusText}</span>
            </Link>
          </li>
        ))}
        <li>
          {canAdd ? (
            <Link href="/sites/new" className={styles.navLink}>
              Add site
            </Link>
          ) : (
            <span className={styles.navLink} aria-disabled="true">
              Add site{limitHint ? ` (${limitHint})` : ''}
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
  children,
}: {
  /** hrefs may contain `:site`, replaced with the current site id. */
  nav: NavItem[];
  footerNav: NavItem[];
  sites: ShellSite[];
  canAddSite: boolean;
  limitHint?: string;
  account: ReactNode;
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
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) =>
    setOpenPath((cur) => ((typeof v === 'function' ? v(cur === pathname) : v) ? pathname : null));
  const [help, setHelp] = useState(false);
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
        className={`${styles.navLink} ${active(n.href) ? styles.navActive : ''}`}
        aria-current={active(n.href) ? 'page' : undefined}
      >
        <span>{n.label}</span>
        {n.count ? (
          <span className={styles.count}>
            {n.count}
            <span className={styles.srOnly}> {n.countLabel ?? 'items'}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );

  return (
    <div className={styles.shell}>
      <a href="#main" className={styles.skip}>
        Skip to content
      </a>
      <div className={styles.topbar}>
        <button
          type="button"
          className={styles.menuBtn}
          aria-expanded={open}
          aria-controls="app-sidebar"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Close menu' : 'Menu'}
        </button>
        <strong>Klyroo Watch</strong>
      </div>
      <div
        className={open ? styles.scrimOpen : styles.scrim}
        onClick={() => setOpen(false)}
        aria-hidden
      />
      <aside id="app-sidebar" className={`${styles.sidebar} ${open ? styles.sidebarOpen : ''}`}>
        <Link href="/sites" className={styles.brand}>
          Klyroo Watch
        </Link>
        <div className={styles.siteSwitch}>
          <SiteSwitcher
            sites={sites}
            currentId={currentId}
            canAdd={canAddSite}
            limitHint={limitHint}
          />
        </div>
        <nav aria-label="Primary">
          <ul className={styles.nav}>{navItems.map(renderItem)}</ul>
        </nav>
        <nav aria-label="Account and help" className={styles.sidebarFooter}>
          <ul className={styles.nav}>
            <li>
              <Link href="/help" className={styles.navLink}>
                Help
              </Link>
            </li>
            {footerItems.map(renderItem)}
          </ul>
          {account}
        </nav>
      </aside>
      <main id="main" className={styles.main}>
        {children}
      </main>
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
