import type { ReactNode } from 'react';
import Link from 'next/link';
import { brand } from '@/config/brand';
import { PLANS } from '@/app/_data/plans';
import { Icon, LogoMark, type IconName } from '@/ui';
import styles from '../marketing.module.css';
import x from './extra.module.css';

export const CATCH: {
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

export function SectionHead({
  kicker,
  title,
  id,
  children,
}: {
  kicker: string;
  title: ReactNode;
  id: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.sectionHead}>
      <p className={styles.kicker}>{kicker}</p>
      <h2 id={id} className={styles.h2}>
        {title}
      </h2>
      {children ? <p className={styles.sub}>{children}</p> : null}
    </div>
  );
}

export function TrustRow() {
  const items: [IconName, string, ReactNode][] = [
    ['shield', 'Public pages only', 'No logins, no admin API, no tokens.'],
    ['user', 'Proof you own it', 'DNS record or meta tag before monitoring.'],
    ['clock', 'Polite by design', 'Two requests at a time, honours Retry-After.'],
    [
      'search',
      'Open about it',
      <>
        Published user agent, see <Link href="/bot">/bot</Link>.
      </>,
    ],
  ];
  return (
    <div className={styles.wrap}>
      <ul className={styles.trust} aria-label="How we treat your store">
        {items.map(([icon, t, d]) => (
          <li key={t}>
            <span className={styles.trustIcon}>
              <Icon name={icon} size={20} />
            </span>
            <strong>{t}</strong>
            <span>{d}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CatchSection() {
  return (
    <section className={styles.section} aria-labelledby="catch-h">
      <div className={styles.wrap}>
        <SectionHead
          kicker="What we catch"
          id="catch-h"
          title="Five kinds of check, each with a clear severity."
        >
          Every issue says what changed, where, since when and what to check first.
        </SectionHead>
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
  );
}

export function HowItWorks() {
  return (
    <section className={`${styles.section} ${styles.sectionAlt}`} aria-labelledby="how-h">
      <div className={styles.wrap}>
        <SectionHead kicker="How it works" id="how-h" title="Three steps, about five minutes." />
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
  );
}

export function AlertMock() {
  return (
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
  );
}

export function PlanGrid({ href }: { href?: string }) {
  return (
    <ul className={styles.plans}>
      {Object.values(PLANS).map((p) => (
        <li
          key={p.tier}
          className={`${styles.plan} ${p.tier === 'growth' ? styles.planFeatured : ''}`}
        >
          <h3>{p.name}</h3>
          <p className={styles.price}>
            ${p.priceUsd}
            <small> a month</small>
          </p>
          <ul className={styles.planFacts}>
            {[
              `${p.maxSites} ${p.maxSites === 1 ? 'site' : 'sites'}`,
              `${p.maxUrls.toLocaleString('en-GB')} monitored URLs`,
              `${p.historyDays}-day history`,
              'Email alerts for every severity',
            ].map((t) => (
              <li key={t}>
                <Icon name="check" size={16} strokeWidth={2.25} />
                {t}
              </li>
            ))}
          </ul>
          {href ? (
            <div className={styles.planFoot}>
              <a
                href={href}
                className={`kw-btn ${p.tier === 'growth' ? 'kw-btn-primary' : 'kw-btn-secondary'}`}
              >
                Start with {p.name}
              </a>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const Yes = ({ label = 'Included' }: { label?: string }) => (
  <span className={x.yes}>
    <Icon name="check" size={16} strokeWidth={2.5} />
    <span>{label}</span>
  </span>
);

export function PlanTable() {
  const plans = Object.values(PLANS);
  const rows: [string, (p: (typeof plans)[number]) => ReactNode][] = [
    ['Price', (p) => `$${p.priceUsd} a month`],
    ['Sites', (p) => p.maxSites],
    ['Monitored URLs', (p) => p.maxUrls.toLocaleString('en-GB')],
    ['History', (p) => `${p.historyDays} days`],
    ['All five checks (URL, IMG, PRS, RDR, SEO)', () => <Yes />],
    ['Must-stay-live watchlist', () => <Yes />],
    ['Email alerts for every severity', () => <Yes />],
    ['Recovery emails and summaries', () => <Yes />],
  ];
  return (
    <div
      className={x.tableWrap}
      tabIndex={0}
      role="region"
      aria-label="Plan comparison, scrolls sideways on small screens"
    >
      <table className={x.compare}>
        <caption>Prices in US dollars, billed monthly.</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="kw-sr-only">Feature</span>
            </th>
            {plans.map((p) => (
              <th key={p.tier} scope="col" className={p.tier === 'growth' ? x.feat : undefined}>
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {plans.map((p) => (
                <td key={p.tier} className={p.tier === 'growth' ? x.feat : undefined}>
                  {cell(p)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Faq({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <div className={styles.faqList}>
      {items.map(([q, a]) => (
        <details key={q}>
          <summary>
            {q}
            <Icon name="chevronDown" size={20} />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}

export function FinalCta({ appUrl }: { appUrl: string }) {
  return (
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
  );
}

export function PageHero({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.pageHero}>
      <p className={styles.kicker}>{kicker}</p>
      <h1>{title}</h1>
      {children ? <p className={styles.lead}>{children}</p> : null}
    </header>
  );
}
