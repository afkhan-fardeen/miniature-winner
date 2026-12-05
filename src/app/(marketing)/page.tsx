import { brand } from '@/config/brand';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { hostConfigFromEnv } from '@/lib/auth';
import { Icon, LogoMark, type IconName } from '@/ui';
import { PlanGrid } from './PlanGrid';
import { ProductPreview } from './ProductPreview';
import styles from './marketing.module.css';

export const metadata: Metadata = {
  title: { absolute: `${brand.productName}: know when something breaks in your Shopify store` },
  openGraph: {
    images: [
      {
        url: '/og/home.png',
        width: 1200,
        height: 630,
        alt: `${brand.productName}: find out first, before your customers do`,
      },
    ],
  },
  twitter: { card: 'summary_large_image', images: ['/og/home.png'] },
  description:
    'Monitor your Shopify storefront for broken pages, missing images, disappearing products, redirect changes and SEO changes. No app install, no store access.',
};

const CATCH: {
  code: string;
  icon: IconName;
  title: string;
  body: string;
  snippet: ReactNode;
}[] = [
  {
    code: 'URL',
    icon: 'url',
    title: 'Broken URLs',
    body: 'Pages that return errors, time out or loop. We confirm with a second attempt before we tell you.',
    snippet: (
      <>
        GET /products/black-leggings <b>404 Not Found</b>
      </>
    ),
  },
  {
    code: 'IMG',
    icon: 'img',
    title: 'Missing images',
    body: 'Product images that stop loading, so a listing never goes live with a blank gallery.',
    snippet: (
      <>
        /products/linen-shirt image 2 <b>404</b>
      </>
    ),
  },
  {
    code: 'PRS',
    icon: 'prs',
    title: 'Unpublished or missing products',
    body: 'Pin the products that must stay live. If one leaves your sitemap or starts failing, that is Critical.',
    snippet: (
      <>
        /products/trail-jacket <b>left the sitemap</b>
      </>
    ),
  },
  {
    code: 'RDR',
    icon: 'rdr',
    title: 'Redirect problems',
    body: 'Redirects that change destination, chain through several hops or loop back on themselves.',
    snippet: (
      <>
        /collections/sale <s>/collections/summer</s> <ins>/collections/all</ins>
      </>
    ),
  },
  {
    code: 'SEO',
    icon: 'seo',
    title: 'SEO changes',
    body: 'Title, meta description, canonical and robots changes, with the before and after side by side.',
    snippet: (
      <>
        title: Linen Shirt<ins> - SALE</ins>
      </>
    ),
  },
];

const FAQ = [
  [
    'What do you access?',
    'Only public pages: your sitemap, product and collection pages and image URLs. We never ask for store access or admin credentials.',
  ],
  [
    'Do I need to install anything?',
    'No. There is no app to install. You add your domain and prove you own it with a DNS record or a meta tag.',
  ],
  [
    'Can you slow my store down?',
    'No. We crawl politely: at most 2 requests at a time with spacing between them, and we back off when your store asks us to.',
  ],
  [
    'What if my store is password protected?',
    'Use the DNS verification method. The meta tag may not show on the password page.',
  ],
  [
    'How do you decide what counts as a problem?',
    'Every issue has a severity. Critical covers pinned products that fail or disappear. Warning covers unexpected redirects and title changes. Info covers smaller metadata updates.',
  ],
] as const;

export default function MarketingHome() {
  const { appUrl } = hostConfigFromEnv();
  return (
    <>
      <section className={styles.heroSection} aria-labelledby="hero-h">
        <div className={`${styles.wrap} ${styles.heroGrid}`}>
          <div>
            <p className={styles.eyebrow}>
              <LogoMark variant="glyph" size={16} />
              Storefront monitoring for Shopify
            </p>
            <h1 id="hero-h" className={styles.heroH1}>
              Know when something breaks in your <em>Shopify store.</em>
            </h1>
            <p className={styles.lead}>
              {brand.productName} checks your public storefront around the clock and emails you
              within minutes when a product, page, image, redirect or title changes for the worse.
            </p>
            <form action={`${appUrl}/signup`} method="get" className={styles.domainForm}>
              <label htmlFor="home-domain" className={styles.domainLabel}>
                Your store domain
              </label>
              <div className={styles.domainRow}>
                <input
                  id="home-domain"
                  name="domain"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  placeholder="shop.example.com"
                  className={styles.domainInput}
                />
                <button
                  type="submit"
                  className="kw-btn kw-btn-primary"
                  style={{ border: 0, font: 'inherit', fontWeight: 500 }}
                >
                  Monitor My Store
                </button>
              </div>
            </form>
            <ul className={styles.assure}>
              {['No app install', 'No store access', 'Public pages only'].map((t) => (
                <li key={t}>
                  <Icon name="check" size={16} strokeWidth={2.5} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <ProductPreview />
        </div>
      </section>

      <div className={styles.wrap}>
        <ul className={styles.trust} aria-label="How we treat your store">
          <li>
            <span className={styles.trustIcon}>
              <Icon name="shield" size={20} />
            </span>
            <strong>Public pages only</strong>
            <span>No logins, no admin API, no tokens.</span>
          </li>
          <li>
            <span className={styles.trustIcon}>
              <Icon name="user" size={20} />
            </span>
            <strong>Proof you own it</strong>
            <span>DNS record or meta tag before monitoring.</span>
          </li>
          <li>
            <span className={styles.trustIcon}>
              <Icon name="clock" size={20} />
            </span>
            <strong>Polite by design</strong>
            <span>Two requests at a time, honours Retry-After.</span>
          </li>
          <li>
            <span className={styles.trustIcon}>
              <Icon name="search" size={20} />
            </span>
            <strong>Open about it</strong>
            <span>
              Published user agent, see <Link href="/bot">/bot</Link>.
            </span>
          </li>
        </ul>
      </div>

      <section className={styles.section} aria-labelledby="catch-h">
        <div className={styles.wrap}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>What we catch</p>
            <h2 id="catch-h" className={styles.h2}>
              Five kinds of check, each with a clear severity.
            </h2>
            <p className={styles.sub}>
              Every issue says what changed, where, since when and what to check first.
            </p>
          </div>
          <ul className={styles.catchGrid}>
            {CATCH.map((c) => (
              <li key={c.code} className={styles.catchCard}>
                <div className={styles.catchHead}>
                  <span className={styles.catchIcon}>
                    <Icon name={c.icon} size={22} strokeWidth={2} />
                  </span>
                  <span className={styles.catchCode}>{c.code}</span>
                </div>
                <h3>{c.title}</h3>
                <p>{c.body}</p>
                <div className={styles.snippet}>{c.snippet}</div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="how-h">
        <div className={styles.wrap}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>How it works</p>
            <h2 id="how-h" className={styles.h2}>
              Three steps, about five minutes.
            </h2>
          </div>
          <ol className={styles.steps}>
            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden />
              <h3>Add your domain</h3>
              <p>Enter the domain customers visit. We look at your public sitemap.</p>
              <div className={styles.mini} aria-hidden>
                <span className={styles.miniField}>shop.example.com</span>
                <span className={styles.miniOk}>
                  <Icon name="check" size={14} strokeWidth={2.5} /> Shopify storefront found
                </span>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden />
              <h3>Prove it&apos;s yours</h3>
              <p>Add a DNS TXT record or a meta tag. We re-check it for you automatically.</p>
              <div className={styles.mini} aria-hidden>
                <span className={styles.miniRow}>
                  <span>TXT</span>
                  <span>_klyroo</span>
                </span>
                <span className={styles.miniField}>klyroo-verify=a1b2c3...</span>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden />
              <h3>Get alerts</h3>
              <p>We email you when something breaks, and again when it is fixed.</p>
              <div className={styles.mini} aria-hidden>
                <span className={styles.miniRow}>
                  <span>[Critical] /products/...</span>
                </span>
                <span className={styles.miniOk}>
                  <Icon name="check" size={14} strokeWidth={2.5} /> Fixed: back after 42 min
                </span>
              </div>
            </li>
          </ol>
          <p className={styles.noteLine}>
            <Icon name="shield" size={18} /> No app install, no store access.
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="alert-h">
        <div className={`${styles.wrap} ${styles.mailSplit}`}>
          <div>
            <p className={styles.kicker}>The alert</p>
            <h2 id="alert-h" className={styles.h2}>
              An email you can act on in ten seconds.
            </h2>
            <p className={styles.sub}>
              Subject line first: severity, what broke, where. Then what we saw and one thing to
              check.
            </p>
            <ul className={styles.ticks}>
              {[
                'Sent only after a second attempt confirms the problem',
                'One button to open the issue, one link to open the page',
                'A recovery email when it is fixed, with how long it lasted',
              ].map((t) => (
                <li key={t}>
                  <Icon name="check" size={18} strokeWidth={2.25} />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <figure className={styles.mail} style={{ margin: 0 }}>
            <div className={styles.mailHead}>
              <strong>[Critical] /products/black-leggings returns 404 on example.com</strong>
              <span>{brand.productName} to you</span>
            </div>
            <div className={styles.mailBody}>
              <span className={styles.mailBar}>
                <Icon name="critical" size={16} strokeWidth={2.25} /> Severity: Critical
              </span>
              <h3>/products/black-leggings returns 404</h3>
              <p>We checked this page 2 times and got 404 both times. It was fine at 09:30.</p>
              <p style={{ color: 'var(--kw-ink-2)' }}>
                Suggested action: check whether the product handle changed or the product was
                unpublished.
              </p>
              <span className={styles.mailBtn}>View issue</span>
              <figcaption style={{ fontSize: 12, color: 'var(--kw-ink-3)' }}>
                Example alert, for illustration
              </figcaption>
            </div>
          </figure>
        </div>
      </section>

      <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="price-h">
        <div className={styles.wrap}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>Pricing</p>
            <h2 id="price-h" className={styles.h2}>
              Priced by monitored URLs, not products.
            </h2>
          </div>
          <PlanGrid href={`${appUrl}/signup`} />
          <p className={styles.fineprint}>
            Prices in US dollars. <Link href="/pricing">Compare plans</Link>.
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="faq-h">
        <div className={styles.wrap}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>Questions</p>
            <h2 id="faq-h" className={styles.h2}>
              Before you add your store.
            </h2>
          </div>
          <div className={styles.faqList}>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Icon name="chevronDown" size={20} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <div className={styles.wrap}>
        <section className={styles.band} aria-labelledby="cta-h">
          <div className={styles.bandMark} aria-hidden>
            <LogoMark variant="glyph" size={320} />
          </div>
          <h2 id="cta-h">Find out first, before your customers do.</h2>
          <p>Add your domain, verify it and get your first scan within minutes.</p>
          <a href={`${appUrl}/signup`} className="kw-btn kw-btn-primary">
            Monitor my store
          </a>
        </section>
      </div>
    </>
  );
}
