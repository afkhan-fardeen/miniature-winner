import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { Icon, LogoMark } from '@/ui';
import { JsonLd } from '../../(marketing)/_components/JsonLd';
import styles from '../company.module.css';

const TITLE = 'Klyroo: quiet software for people who run online stores';
const DESC =
  'Klyroo builds focused apps for online merchants. Our first app, Klyroo Sentinel, tells you when something breaks in your Shopify store.';

export const metadata: Metadata = {
  metadataBase: new URL(brand.parentUrl),
  title: { absolute: TITLE },
  description: DESC,
  applicationName: brand.companyName,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: brand.companyName,
    title: TITLE,
    description: DESC,
    url: '/',
    images: [{ url: '/og/company.png', width: 1200, height: 630, alt: 'Klyroo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESC,
    images: ['/og/company.png'],
  },
};

const PRINCIPLES = [
  [
    'user',
    'Small and focused',
    'Each Klyroo app does one job and does it well. No suites, no dashboards you have to learn.',
  ],
  [
    'shield',
    'Ask for as little as possible',
    'Our apps work from what is already public wherever they can. We say plainly what we read and what we never touch.',
  ],
  [
    'help',
    'Plain language',
    'Alerts say what changed, where and what to check. No hype, no jargon, no guessing what a number means.',
  ],
] as const;

export default function CompanyHome() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: brand.companyName,
          url: brand.parentUrl,
          logo: `${brand.parentUrl}/icon-512.png`,
          description: DESC,
          email: brand.supportEmail,
          makesOffer: {
            '@type': 'Offer',
            itemOffered: {
              '@type': 'SoftwareApplication',
              name: brand.productName,
              url: brand.marketingUrl,
            },
          },
        }}
      />
      <section id="top" className={styles.hero} aria-labelledby="co-h">
        <div className={`${styles.wrap} ${styles.heroGrid}`}>
          <div>
            <p className={styles.eyebrow}>
              <span className={styles.dot} aria-hidden />
              {brand.companyName}
            </p>
            <h1 id="co-h" className={styles.h1}>
              Quiet software for people who <span>run online stores.</span>
            </h1>
            <p className={styles.lead}>
              {brand.companyName} builds focused apps that watch over the parts of a store you
              should not have to babysit. Our first app, {brand.productName}, tells you when
              something breaks.
            </p>
            <div className={styles.actions}>
              <a href={brand.marketingUrl} className="kw-btn kw-btn-primary">
                Meet {brand.productName}
              </a>
              <a href="#contact" className="kw-btn kw-btn-secondary">
                Get in touch
              </a>
            </div>
          </div>
          <figure className={styles.plate} style={{ margin: 0 }}>
            <LogoMark size={150} />
            <figcaption className={styles.plateCap}>
              The lookout. {brand.productName} is the first Klyroo app.
            </figcaption>
          </figure>
        </div>
      </section>

      <section id="apps" className={`${styles.section} ${styles.alt}`} aria-labelledby="apps-h">
        <div className={styles.wrap}>
          <div className={styles.head}>
            <p className={styles.kicker}>Apps</p>
            <h2 id="apps-h" className={styles.h2}>
              One app today, more on the way.
            </h2>
          </div>
          <ul className={styles.appGrid}>
            <li className={styles.app}>
              <div className={styles.appHead}>
                <LogoMark size={40} title={brand.productName} />
                <span className="kw-chip">Available now</span>
              </div>
              <h3 className={styles.appName}>{brand.productName}</h3>
              <p className={styles.appBody}>
                Storefront monitoring for Shopify. It checks your public pages around the clock and
                emails you when a product, page, image, redirect or title changes for the worse. No
                app install, no store access.
              </p>
              <ul className={styles.appFacts} aria-label="What Sentinel checks">
                {[
                  'Broken URLs',
                  'Missing images',
                  'Missing products',
                  'Redirects',
                  'SEO changes',
                ].map((t) => (
                  <li key={t} className="kw-chip">
                    {t}
                  </li>
                ))}
              </ul>
              <div>
                <a href={brand.marketingUrl} className="kw-btn kw-btn-primary">
                  Visit {brand.productName}
                  <Icon name="arrow" size={16} />
                </a>
              </div>
            </li>
            <li className={styles.soon}>
              <span className="kw-badge-accent" style={{ alignSelf: 'flex-start' }}>
                Next
              </span>
              <h3>More Klyroo apps are coming.</h3>
              <p>
                We are working on the next tools for merchants. Tell us what costs you the most time
                and we will tell you if we can help.
              </p>
              <div>
                <a
                  href={`mailto:${brand.supportEmail}?subject=App%20idea`}
                  className="kw-btn kw-btn-secondary"
                >
                  Share an idea
                </a>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <section id="company" className={styles.section} aria-labelledby="co2-h">
        <div className={styles.wrap}>
          <div className={styles.head}>
            <p className={styles.kicker}>Company</p>
            <h2 id="co2-h" className={styles.h2}>
              How we build.
            </h2>
          </div>
          <ul className={styles.tiles}>
            {PRINCIPLES.map(([icon, t, d]) => (
              <li key={t} className={styles.tile}>
                <span className={styles.tileIcon}>
                  <Icon name={icon} size={20} />
                </span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="contact" className={`${styles.section} ${styles.alt}`} aria-labelledby="ct-h">
        <div className={`${styles.wrap} ${styles.about}`}>
          <div>
            <p className={styles.kicker}>Contact</p>
            <h2 id="ct-h" className={styles.h2}>
              Talk to a person.
            </h2>
            <p className={styles.sub}>
              Questions about an app, a partnership or how we handle data. Write to us and a real
              person answers.
            </p>
          </div>
          <div className={styles.contact}>
            <h3>Email</h3>
            <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
            <h3>Legal</h3>
            <p style={{ margin: 0 }}>
              <a href={`${brand.marketingUrl}/legal/privacy`}>Privacy policy</a>
              {' · '}
              <a href={`${brand.marketingUrl}/legal/terms`}>Terms of service</a>
              {' · '}
              <a href={`${brand.marketingUrl}/security`}>Security</a>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
