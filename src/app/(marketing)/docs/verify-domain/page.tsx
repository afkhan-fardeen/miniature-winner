import type { Metadata } from 'next';
import { Icon } from '@/ui';
import styles from '../../marketing.module.css';

export const metadata: Metadata = {
  title: 'Verify your domain',
  description: 'Prove you own your store with a DNS TXT record or a meta tag.',
  alternates: { canonical: '/docs/verify-domain' },
};

export default function VerifyDomainDocs() {
  return (
    <div className={styles.wrap}>
      <header className={styles.pageHero}>
        <p className={styles.kicker}>Docs</p>
        <h1>Verify your domain</h1>
        <p className={styles.lead}>
          We only monitor stores their owners have verified. Pick whichever method is easier.
        </p>
      </header>
      <div className={styles.docLayout}>
        <nav aria-label="On this page" className={styles.toc}>
          <strong>On this page</strong>
          <a href="#dns">DNS TXT record</a>
          <a href="#meta">Meta tag</a>
          <a href="#password">Password-protected stores</a>
          <a href="#myshopify">myshopify.com domains</a>
        </nav>
        <div className={styles.prose}>
          <div className={styles.optionGrid}>
            <div className={styles.option} id="dns">
              <h2>Option 1: DNS TXT record</h2>
              <p>
                Add a TXT record named <code>_klyroo.your-domain.com</code> with the value shown in
                the app, for example <code>klyroo-verify=TOKEN</code>. DNS changes can take a few
                minutes.
              </p>
            </div>
            <div className={styles.option} id="meta">
              <h2>Option 2: meta tag</h2>
              <p>
                In Shopify open Online Store, then Themes, then Edit code. Paste the tag from the
                app inside the head of <code>theme.liquid</code> and save:{' '}
                <code>{'<meta name="klyroo-site-verification" content="TOKEN">'}</code>
              </p>
            </div>
          </div>
          <h2 id="password">Password-protected stores</h2>
          <p>Use DNS. The meta tag may not render on the password page.</p>
          <h2 id="myshopify">myshopify.com domains</h2>
          <p>You cannot edit DNS for these, so use the meta tag.</p>
          <div className={styles.callout}>
            <Icon name="clock" size={18} />
            <span>
              The app re-checks every 10 seconds for 5 minutes after you start. You can also press
              Check now.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
