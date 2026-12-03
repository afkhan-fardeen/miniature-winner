import type { Metadata } from 'next';
import styles from '../../marketing.module.css';

export const metadata: Metadata = {
  title: 'Verify your domain',
  description: 'Prove you own your store with a DNS TXT record or a meta tag.',
};

export default function VerifyDomainDocs() {
  return (
    <section className={styles.prose}>
      <h1>Verify your domain</h1>
      <p>We only monitor stores their owners have verified. Pick whichever method is easier.</p>
      <h2>Option 1: DNS TXT record</h2>
      <p>
        Add a TXT record named <code>_klyroo.your-domain.com</code> with the value shown in the app,
        for example <code>klyroo-verify=TOKEN</code>. DNS changes can take a few minutes.
      </p>
      <h2>Option 2: meta tag</h2>
      <p>
        In Shopify open Online Store, then Themes, then Edit code. Paste the tag from the app inside
        the head of <code>theme.liquid</code> and save:{' '}
        <code>{'<meta name="klyroo-site-verification" content="TOKEN">'}</code>
      </p>
      <h2>Password-protected stores</h2>
      <p>Use DNS. The meta tag may not render on the password page.</p>
      <h2>myshopify.com domains</h2>
      <p>You cannot edit DNS for these, so use the meta tag.</p>
    </section>
  );
}
