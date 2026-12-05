import { PLANS } from '@/app/_data/plans';
import { Icon } from '@/ui';
import styles from './marketing.module.css';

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
            <li>
              <Icon name="check" size={16} strokeWidth={2.25} />
              {p.maxSites} {p.maxSites === 1 ? 'site' : 'sites'}
            </li>
            <li>
              <Icon name="check" size={16} strokeWidth={2.25} />
              {p.maxUrls.toLocaleString('en-GB')} monitored URLs
            </li>
            <li>
              <Icon name="check" size={16} strokeWidth={2.25} />
              {p.historyDays}-day history
            </li>
            <li>
              <Icon name="check" size={16} strokeWidth={2.25} />
              Email alerts for every severity
            </li>
          </ul>
          {href ? (
            <div className={styles.planFoot}>
              <a
                href={href}
                className={`${'kw-btn'} ${p.tier === 'growth' ? 'kw-btn-primary' : 'kw-btn-secondary'}`}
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
