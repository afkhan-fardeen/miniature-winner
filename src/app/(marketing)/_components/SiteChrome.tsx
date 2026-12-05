import Link from 'next/link';
import { brand } from '@/config/brand';
import { Icon, Logo, LogoMark, ThemeToggle } from '@/ui';
import styles from '../marketing.module.css';
import x from './extra.module.css';

const NAV = [
  { href: '/how-monitoring-works', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/security', label: 'Security' },
  { href: '/docs/verify-domain', label: 'Docs' },
] as const;

/** Sentinel marketing header. Narrow screens use a no-JS disclosure menu. */
export function SiteHeader({ appUrl }: { appUrl: string }) {
  return (
    <div className={styles.headerBar}>
      <header className={`${styles.header} ${styles.wrap}`}>
        <Link href="/" className={styles.brand} aria-label={`${brand.productName} home`}>
          <span className={styles.logoFull}>
            <Logo size={30} />
          </span>
          <span className={styles.logoSym}>
            <LogoMark size={30} />
          </span>
        </Link>
        <nav aria-label="Main" className={styles.nav}>
          <span className={x.navLinks}>
            {NAV.map((n) => (
              <Link key={n.href} href={n.href}>
                {n.label}
              </Link>
            ))}
            <ThemeToggle compact />
          </span>
          <a href={`${appUrl}/login`}>Log in</a>
          <a href={`${appUrl}/signup`} className={`${styles.cta} ${x.headCta}`}>
            Monitor my store
          </a>
          <details className={x.menu}>
            <summary aria-label="Menu">
              <Icon name="menu" size={20} />
              Menu
            </summary>
            <div className={x.menuPanel}>
              {NAV.map((n) => (
                <Link key={n.href} href={n.href}>
                  {n.label}
                </Link>
              ))}
              <Link href="/scan">Free scan</Link>
              <div className={x.menuFoot}>
                <ThemeToggle compact />
                <a href={`${appUrl}/signup`} className="kw-btn kw-btn-primary">
                  Monitor my store
                </a>
              </div>
            </div>
          </details>
        </nav>
      </header>
    </div>
  );
}

export function SiteFooter({ appUrl }: { appUrl: string }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.wrap}>
        <div className={styles.footGrid}>
          <div className={styles.footBrand}>
            <Logo size={28} />
            <p>
              Storefront monitoring for Shopify. Reads public pages only, never asks for store
              access.
            </p>
          </div>
          <nav aria-label="Product" className={styles.footCol}>
            <h2>Product</h2>
            <ul>
              <li>
                <Link href="/how-monitoring-works">How monitoring works</Link>
              </li>
              <li>
                <Link href="/pricing">Pricing</Link>
              </li>
              <li>
                <Link href="/scan">Free scan</Link>
              </li>
              <li>
                <Link href="/docs/verify-domain">Verify your domain</Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Trust and legal" className={styles.footCol}>
            <h2>Trust</h2>
            <ul>
              <li>
                <Link href="/security">Security</Link>
              </li>
              <li>
                <Link href="/bot">Our crawler</Link>
              </li>
              <li>
                <Link href="/legal/privacy">Privacy</Link>
              </li>
              <li>
                <Link href="/legal/terms">Terms</Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Company" className={styles.footCol}>
            <h2>Company</h2>
            <ul>
              <li>
                <a href={brand.parentUrl}>{brand.companyName}</a>
              </li>
              <li>
                <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
              </li>
              <li>
                <a href={`${appUrl}/login`}>Log in</a>
              </li>
            </ul>
          </nav>
        </div>
        <div className={styles.footTheme}>
          <ThemeToggle />
        </div>
        <p className={styles.legalLine}>
          <span>
            {brand.productName} is a <a href={brand.parentUrl}>{brand.companyName}</a> product.
          </span>
          <span>Shopify is a trademark of Shopify Inc. Klyroo is not affiliated with Shopify.</span>
        </p>
      </div>
    </footer>
  );
}
