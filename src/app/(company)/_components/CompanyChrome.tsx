import { brand } from '@/config/brand';
import { ParentWordmark, ThemeToggle } from '@/ui';
import styles from '../company.module.css';

export function CompanyHeader() {
  return (
    <div className={styles.headerBar}>
      <header className={`${styles.header} ${styles.wrap}`}>
        <a href="#top" className={styles.brand} aria-label={`${brand.companyName} home`}>
          <ParentWordmark size={22} title={brand.companyName} />
        </a>
        <nav aria-label="Main" className={styles.nav}>
          <a href="#apps" className={styles.navHide}>
            Apps
          </a>
          <a href="#company" className={styles.navHide}>
            Company
          </a>
          <a href="#contact">Contact</a>
          <a href={brand.marketingUrl} className={styles.cta}>
            Klyroo Sentinel
          </a>
        </nav>
      </header>
    </div>
  );
}

export function CompanyFooter() {
  const m = brand.marketingUrl;
  return (
    <footer className={styles.footer}>
      <div className={styles.wrap}>
        <div className={styles.footTop}>
          <div>
            <ParentWordmark size={20} title={brand.companyName} />
            <p>Quiet software for people who run online stores.</p>
          </div>
          <nav aria-label="Footer">
            <ul className={styles.footLinks}>
              <li>
                <a href={m}>{brand.productName}</a>
              </li>
              <li>
                <a href={`${m}/legal/privacy`}>Privacy</a>
              </li>
              <li>
                <a href={`${m}/legal/terms`}>Terms</a>
              </li>
              <li>
                <a href={`${m}/security`}>Security</a>
              </li>
              <li>
                <a href={`mailto:${brand.supportEmail}`}>Contact</a>
              </li>
            </ul>
          </nav>
        </div>
        <div className={styles.footBottom}>
          <p>Shopify is a trademark of Shopify Inc. Klyroo is not affiliated with Shopify.</p>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
