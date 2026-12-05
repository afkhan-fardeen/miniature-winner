'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './brand/Icon';
import { Sheet } from './Sheet';
import { ThemeToggle } from './ThemeToggle';
import styles from './mobile.module.css';

export interface MobileTab {
  href: string;
  label: string;
  icon: IconName;
  count?: number | undefined;
  countLabel?: string | undefined;
}
export interface MobileLink {
  href: string;
  label: string;
  icon: IconName;
  hint?: string;
}

const active = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/**
 * Phone navigation: a bottom tab bar (Overview, Issues, Watchlist, Resources, More) with safe-area
 * padding and 56 px targets. "More" opens a sheet with everything else, theme and sign out.
 */
export function BottomTabBar({
  tabs,
  more,
  account,
  email,
}: {
  tabs: MobileTab[];
  more: MobileLink[];
  account: ReactNode;
  email?: string | undefined;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) {
    setLastPath(path);
    if (open) setOpen(false);
  }
  const moreActive = more.some((m) => active(path, m.href));
  return (
    <>
      <nav aria-label="Main" className={styles.tabbar}>
        <ul>
          {tabs.map((t) => {
            const on = active(path, t.href);
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  className={`${styles.tab} ${on ? styles.tabOn : ''}`}
                  aria-current={on ? 'page' : undefined}
                >
                  <span className={styles.tabIcon}>
                    <Icon name={t.icon} size={22} strokeWidth={on ? 2.1 : 1.75} />
                    {t.count ? (
                      <span className={styles.tabCount} aria-hidden>
                        {t.count > 99 ? '99+' : t.count}
                      </span>
                    ) : null}
                  </span>
                  <span className={styles.tabLabel}>{t.label}</span>
                  {t.count ? (
                    <span className={styles.srOnly}>
                      , {t.count} {t.countLabel ?? 'items'}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              className={`${styles.tab} ${moreActive ? styles.tabOn : ''}`}
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <span className={styles.tabIcon}>
                <Icon name="menu" size={22} strokeWidth={moreActive ? 2.1 : 1.75} />
              </span>
              <span className={styles.tabLabel}>More</span>
            </button>
          </li>
        </ul>
      </nav>
      <Sheet open={open} onClose={() => setOpen(false)} title="More">
        <ul className={styles.moreList}>
          {more.map((m) => (
            <li key={m.href}>
              <Link
                href={m.href}
                className={styles.moreItem}
                aria-current={active(path, m.href) ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon name={m.icon} size={20} />
                <span>
                  {m.label}
                  {m.hint ? <small>{m.hint}</small> : null}
                </span>
                <Icon name="chevron" size={16} />
              </Link>
            </li>
          ))}
        </ul>
        <div className={styles.moreFoot}>
          {email ? <p className={styles.moreMail}>{email}</p> : null}
          <ThemeToggle />
          {account}
        </div>
      </Sheet>
    </>
  );
}

export interface MobileSite {
  id: string;
  domain: string;
  statusText: string;
  tone: 'ok' | 'warn' | 'bad';
}

/** Top-bar site switcher for phones: the current domain with a status dot, opening a sheet. */
export function MobileSiteSwitcher({
  sites,
  currentId,
  canAdd,
  limitHint,
}: {
  sites: MobileSite[];
  currentId: string | undefined;
  canAdd: boolean;
  limitHint?: string | undefined;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) {
    setLastPath(path);
    if (open) setOpen(false);
  }
  const [q, setQ] = useState('');
  const current = sites.find((s) => s.id === currentId) ?? sites[0];
  const shown = sites.filter((s) => s.domain.includes(q.trim().toLowerCase()));
  const dot = (t: MobileSite['tone']) =>
    `${styles.dot} ${t === 'warn' ? styles.dotWarn : t === 'bad' ? styles.dotBad : ''}`;
  return (
    <>
      <button
        type="button"
        className={styles.siteBtn}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {current ? <span className={dot(current.tone)} aria-hidden /> : null}
        <span className={styles.siteBtnText}>
          <span className={styles.srOnly}>Site: </span>
          {current?.domain ?? 'Add your store'}
        </span>
        <Icon name="chevronDown" size={14} />
        {current ? <span className={styles.srOnly}>{current.statusText}</span> : null}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Switch site">
        {sites.length > 6 ? (
          <input
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label="Search sites"
            className={styles.sheetSearch}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        ) : null}
        <ul className={styles.moreList}>
          {shown.map((s) => (
            <li key={s.id}>
              <Link
                href={`/sites/${s.id}/overview`}
                className={styles.moreItem}
                aria-current={s.id === current?.id ? 'true' : undefined}
                onClick={() => setOpen(false)}
              >
                <span className={dot(s.tone)} aria-hidden />
                <span>
                  {s.domain}
                  <small>{s.statusText}</small>
                </span>
                {s.id === current?.id ? <Icon name="check" size={18} /> : <span />}
              </Link>
            </li>
          ))}
          <li>
            {canAdd ? (
              <Link href="/sites/new" className={styles.moreItem} onClick={() => setOpen(false)}>
                <Icon name="plus" size={20} />
                <span>Add site</span>
                <Icon name="chevron" size={16} />
              </Link>
            ) : (
              <Link href="/settings/billing" className={styles.moreItem}>
                <Icon name="plus" size={20} />
                <span>
                  Add site<small>{limitHint ?? 'Plan limit reached'}. See plans.</small>
                </span>
                <Icon name="chevron" size={16} />
              </Link>
            )}
          </li>
        </ul>
      </Sheet>
    </>
  );
}
